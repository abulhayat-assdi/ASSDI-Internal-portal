import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { startIncubationTestDatabase } from "../../test/incubation-database";

type Session = { id: string; role: string; courseId: string; displayName: string; email: string; studentBatchName?: string; studentRoll?: string };
let session: Session | null = null;
vi.mock("@/lib/auth", () => ({
    getSessionUser: async () => session,
    isAdmin: (u: Session) => u.role === "admin",
    isTeacherOrAdmin: (u: Session) => u.role === "admin" || u.role === "teacher",
    hasRequiredPermission: (u: Session) => u.role === "admin",
    invalidateUserOverrideCache: () => undefined,
}));

let fixture: Awaited<ReturnType<typeof startIncubationTestDatabase>>;
let prisma: (typeof import("@/lib/db"))["prisma"];
const storage = mkdtempSync(path.join(tmpdir(), "student-photo-"));

const C = "course-id";
const student = (n: number, batch: string): Session => ({
    id: `s${n}`, role: "student", courseId: C, displayName: `Student ${n}`, email: `s${n}@t.local`, studentBatchName: batch, studentRoll: String(n),
});
const s1 = student(1, "B-01");
const s2 = student(2, "B-01");
const s3 = student(3, "B-02");
const admin: Session = { id: "admin-1", role: "admin", courseId: C, displayName: "Admin", email: "a@t.local" };

const req = (url: string, method: string, body?: unknown) =>
    new NextRequest(`http://localhost${url}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { "content-type": "application/json" },
    });
const list = (userId: string) => prisma.studentNotification.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
/** Notifications are written after the answer, so wait for them. */
const eventually = (check: () => Promise<void>) => vi.waitFor(check, { timeout: 5000, interval: 50 });

let attendanceId = "";
beforeAll(async () => {
    fixture = await startIncubationTestDatabase(60000 + (process.pid % 3000));
    process.env.DATABASE_URL = fixture.url;
    process.env.LOCAL_STORAGE_PATH = storage;
    prisma = (await import("@/lib/db")).prisma;
    await prisma.course.create({ data: { id: C, slug: "notify", name: "Notify" } });
    for (const s of [s1, s2, s3]) {
        const name = s.studentBatchName!;
        const batch = await prisma.batch.upsert({ where: { courseId_name: { courseId: C, name } }, update: {}, create: { courseId: C, name } });
        await prisma.batchStudent.create({ data: { courseId: C, batchId: batch.id, batchName: name, roll: s.studentRoll!, name: s.displayName, phone: "017" } });
        await prisma.user.create({ data: { id: s.id, courseId: C, email: s.email, passwordHash: "x", displayName: s.displayName, role: "student", studentBatchName: name, studentRoll: s.studentRoll } });
    }
    await prisma.user.create({ data: { id: admin.id, courseId: C, email: admin.email, passwordHash: "x", displayName: "Admin", role: "admin" } });
    // A login whose roll is not on the roster hears nothing about the batch.
    await prisma.user.create({ data: { id: "ghost", courseId: C, email: "g@t.local", passwordHash: "x", displayName: "Ghost", role: "student", studentBatchName: "B-01", studentRoll: "99" } });
    const batch = await prisma.batch.findFirstOrThrow({ where: { name: "B-01" } });
    const row = await prisma.batchStudent.findFirstOrThrow({ where: { roll: "1" } });
    attendanceId = (await prisma.attendanceSession.create({ data: { courseId: C, batchId: batch.id, batchName: "B-01", date: "2026-12-01", takenByUid: "t", takenByName: "T" } })).id;
    await prisma.attendanceRecord.create({ data: { courseId: C, sessionId: attendanceId, studentId: row.id, roll: "1", studentName: "Student 1", status: "ABSENT" } });
}, 120_000);

afterAll(async () => {
    await prisma?.$disconnect();
    await fixture?.stop();
    rmSync(storage, { recursive: true, force: true });
});

describe("student notifications", () => {
    let submissionId = "";

    it("a new homework reaches the enrolled students of that batch only, and goes when it is deleted", async () => {
        const { POST, DELETE } = await import("@/app/api/homework/assignments/route");
        session = admin;
        const res = await POST(req("/api/homework/assignments", "POST", { title: "Pitch", batchName: "B-01", deadlineDate: "2026-12-30", marksEnabled: true, totalMarks: 10 }));
        expect(res.status).toBe(201);
        const { id } = await res.json();
        await eventually(async () => expect(await list("s1")).toHaveLength(1));
        expect((await list("s1"))[0]).toMatchObject({ type: "homework", title: "নতুন হোমওয়ার্ক: Pitch", readAt: null });
        expect(await list("s2")).toHaveLength(1);
        expect(await list("s3")).toHaveLength(0);
        expect(await list("ghost")).toHaveLength(0);

        submissionId = (await prisma.homeworkSubmission.create({
            data: { courseId: C, studentUid: "s1", studentName: "Student 1", studentRoll: "1", studentBatchName: "B-01", teacherName: "Admin", subject: "Pitch", submissionDate: "2026-12-02", assignmentId: id },
        })).id;

        const extra = await (await POST(req("/x", "POST", { title: "Extra", batchName: "B-02", deadlineDate: "2026-12-30" }))).json();
        await eventually(async () => expect(await list("s3")).toHaveLength(1));
        await DELETE(req(`/api/homework/assignments?id=${extra.id}`, "DELETE"));
        expect(await list("s3")).toHaveLength(0);
    });

    it("marks are told only once returned, updated on a later change, and taken back with the grade", async () => {
        const { PATCH } = await import("@/app/api/homework/grade/route");
        session = admin;
        const marks = async () => (await list("s1")).filter((n) => n.type === "marks");
        await PATCH(req("/x", "PATCH", { submissionId, marks: 7, feedback: "ভালো হয়েছে" }));
        await new Promise((r) => setTimeout(r, 300));
        expect(await marks()).toHaveLength(0);

        await PATCH(req("/x", "PATCH", { submissionId, action: "return" }));
        await eventually(async () => expect(await marks()).toHaveLength(1));
        expect((await marks())[0].body).toContain("7 / 10");
        expect((await marks())[0].body).toContain("ভালো হয়েছে");

        await PATCH(req("/x", "PATCH", { submissionId, marks: 9 }));
        await eventually(async () => expect((await marks())[0].body).toContain("9 / 10"));
        expect(await marks()).toHaveLength(1);

        await PATCH(req("/x", "PATCH", { submissionId, action: "unreturn" }));
        expect(await marks()).toHaveLength(0);
    });

    it("a rejected attendance request carries the note, and the student can apply again", async () => {
        const mine = await import("@/app/api/student/attendance-corrections/route");
        const review = await import("@/app/api/admin/attendance-corrections/route");
        const apply = () => mine.POST(req("/x", "POST", { sessionId: attendanceId, requestedStatus: "PRESENT", reason: "আমি ক্লাসে ছিলাম" }));

        session = s1;
        const first = await apply();
        expect(first.status).toBe(201);
        expect((await apply()).status).toBe(409);

        session = admin;
        const { request } = await first.json();
        await review.PATCH(req("/x", "PATCH", { id: request.id, decision: "REJECTED", reviewNote: "প্রমাণ দিন" }));
        await eventually(async () => {
            const n = (await list("s1")).find((x) => x.type === "attendance");
            expect(n?.body).toContain("প্রমাণ দিন");
            expect(n?.href).toBe(`/student-dashboard/attendance?session=${attendanceId}`);
        });

        session = s1;
        expect((await apply()).status).toBe(201);
        session = admin;
        const { requests } = await (await review.GET(req("/x?status=PENDING", "GET"))).json();
        expect(requests).toHaveLength(1);
        expect(requests[0].earlierRejections).toEqual([{ reviewNote: "প্রমাণ দিন", reviewedByName: "Admin" }]);
    });

    it("students read and mark only their own", async () => {
        const { GET, POST } = await import("@/app/api/student/notifications/route");
        const target = (await list("s1"))[0];
        session = s2;
        await POST(req("/x", "POST", { id: target.id }));
        expect((await list("s1")).find((n) => n.id === target.id)?.readAt).toBeNull();
        const seen = await (await GET(req("/x", "GET"))).json();
        expect(seen.items).toHaveLength(1);

        session = s1;
        await POST(req("/x", "POST", { all: true }));
        expect((await (await GET(req("/x", "GET"))).json()).unread).toBe(0);
        expect((await list("s2"))[0].readAt).toBeNull();

        session = admin;
        expect((await GET(req("/x", "GET"))).status).toBe(401);
    });
});

describe("own profile photo", () => {
    const send = async (bytes: number[], type = "image/jpeg") => {
        const { POST } = await import("@/app/api/student/photo/route");
        const form = new FormData();
        form.append("file", new File([new Uint8Array(bytes)], "p.jpg", { type }));
        return POST(new NextRequest("http://localhost/api/student/photo", { method: "POST", body: form }));
    };
    const JPG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
    const stored = async () => ({
        roster: (await prisma.batchStudent.findFirstOrThrow({ where: { roll: "1" } })).photo,
        login: (await prisma.user.findUniqueOrThrow({ where: { id: "s1" } })).profileImageUrl,
    });

    it("updates the roster and the login, keeps one file, and leaves classmates alone", async () => {
        session = s1;
        const first = await (await send(JPG)).json();
        expect(await stored()).toEqual({ roster: first.url, login: first.url });
        const second = await (await send(JPG)).json();
        expect(second.url).not.toBe(first.url);
        expect(readdirSync(path.join(storage, "student-photos", C, "s1"))).toEqual([path.basename(second.url)]);
        expect((await prisma.batchStudent.findFirstOrThrow({ where: { roll: "2" } })).photo).toBeNull();
    });

    it("refuses files that are not pictures and people who are not students", async () => {
        session = s1;
        expect((await send([1, 2, 3, 4])).status).toBe(400);
        expect((await send(JPG, "text/html")).status).toBe(400);
        session = admin;
        expect((await send(JPG)).status).toBe(401);
    });

    it("can be removed", async () => {
        const { DELETE } = await import("@/app/api/student/photo/route");
        session = s1;
        expect((await DELETE(req("/x", "DELETE"))).status).toBe(200);
        expect(await stored()).toEqual({ roster: null, login: null });
        expect(readdirSync(path.join(storage, "student-photos", C, "s1"))).toEqual([]);
    });
});
