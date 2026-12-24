import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { startIncubationTestDatabase } from "../../test/incubation-database";

// The routes read the session through @/lib/auth; each test sets who is calling.
type Session = {
    id: string;
    role: string;
    courseId: string;
    displayName: string;
    email: string;
    studentBatchName?: string;
    studentRoll?: string;
};
let session: Session | null = null;
vi.mock("@/lib/auth", () => ({
    getSessionUser: async () => session,
    isAdmin: (u: Session) => u.role === "admin",
    isTeacherOrAdmin: (u: Session) => u.role === "admin" || u.role === "teacher",
}));

let fixture: Awaited<ReturnType<typeof startIncubationTestDatabase>>;
let prisma: (typeof import("@/lib/db"))["prisma"];

const COURSE = "course-id";
const BATCH = "B-01";
const admin: Session = { id: "admin-1", role: "admin", courseId: COURSE, displayName: "Admin", email: "a@t.local" };
let ali = { id: "", userId: "user-ali" };
let baki = { id: "", userId: "user-baki" };

const req = (url: string, method: string, body?: unknown) =>
    new NextRequest(`http://localhost${url}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { "content-type": "application/json" },
    });

beforeAll(async () => {
    fixture = await startIncubationTestDatabase(57000 + (process.pid % 3000));
    process.env.DATABASE_URL = fixture.url;
    prisma = (await import("@/lib/db")).prisma;

    await prisma.course.create({ data: { id: COURSE, slug: "identity", name: "Identity Test" } });
    const batch = await prisma.batch.create({ data: { courseId: COURSE, name: BATCH } });
    const mk = (roll: string, name: string, phone: string) =>
        prisma.batchStudent.create({ data: { courseId: COURSE, batchId: batch.id, batchName: BATCH, roll, name, phone } });
    ali.id = (await mk("1", "আলী", "01711111111")).id;
    baki.id = (await mk("2", "Baki Billah", "01722222222")).id;

    for (const [u, roll, name] of [[ali.userId, "1", "আলী"], [baki.userId, "2", "Baki Billah"]] as const) {
        await prisma.user.create({
            data: { id: u, courseId: COURSE, email: `${u}@t.local`, passwordHash: "x", displayName: name, role: "student", studentBatchName: BATCH, studentRoll: roll },
        });
        await prisma.homeworkSubmission.create({
            data: { courseId: COURSE, studentUid: u, studentName: name, studentRoll: roll, studentBatchName: BATCH, teacherName: "T", subject: "S", submissionDate: "2026-12-01" },
        });
        await prisma.studentLeaveRequest.create({
            data: { courseId: COURSE, studentUid: u, studentName: name, studentRoll: roll, studentBatchName: BATCH, startDate: "2026-12-01", endDate: "2026-12-02", reason: "r" },
        });
    }
    const att = await prisma.attendanceSession.create({
        data: { courseId: COURSE, batchId: batch.id, batchName: BATCH, date: "2026-12-01", takenByUid: "t", takenByName: "T" },
    });
    await prisma.attendanceRecord.create({ data: { courseId: COURSE, sessionId: att.id, studentId: ali.id, roll: "1", studentName: "আলী" } });
    await prisma.attendanceRecord.create({ data: { courseId: COURSE, sessionId: att.id, studentId: baki.id, roll: "2", studentName: "Baki Billah" } });
}, 120_000);

afterAll(async () => {
    await prisma?.$disconnect();
    await fixture?.stop();
});

const asStudent = (userId: string, roll: string): Session => ({
    id: userId, role: "student", courseId: COURSE, displayName: "", email: "", studentBatchName: BATCH, studentRoll: roll,
});

describe("student correction requests", () => {
    it("keeps only real changes, ignores roll, and merges into one pending request", async () => {
        const { POST } = await import("@/app/api/student/update-request/route");
        session = asStudent(ali.userId, "1");

        let res = await POST(req("/api/student/update-request", "POST", {
            proposedChanges: { name: "  Ali   Hasan ", phone: "01711111111", roll: "99" },
        }));
        expect(res.status).toBe(201);

        res = await POST(req("/api/student/update-request", "POST", { proposedChanges: { address: "Dhaka" } }));
        expect(res.status).toBe(201);

        const pending = await prisma.studentUpdateRequest.findMany({ where: { studentRoll: "1", status: "pending" } });
        expect(pending).toHaveLength(1);
        expect(pending[0].proposedChanges).toEqual({ name: "Ali Hasan", address: "Dhaka" });
        expect(pending[0].currentData).toEqual({ name: "আলী", address: "" });
    });

    it("rejects a name that is not in English", async () => {
        const { POST } = await import("@/app/api/student/update-request/route");
        session = asStudent(ali.userId, "1");
        const res = await POST(req("/api/student/update-request", "POST", { proposedChanges: { name: "আলী হাসান" } }));
        expect(res.status).toBe(400);
    });

    it("approval applies the change everywhere and confirms the name", async () => {
        const { PATCH } = await import("@/app/api/student/update-request/route");
        session = admin;
        const pending = await prisma.studentUpdateRequest.findFirstOrThrow({ where: { studentRoll: "1", status: "pending" } });
        const res = await PATCH(req("/api/student/update-request", "PATCH", { requestIds: [pending.id], action: "approve" }));
        expect(res.status).toBe(200);

        const s = await prisma.batchStudent.findUniqueOrThrow({ where: { id: ali.id } });
        expect(s.name).toBe("Ali Hasan");
        expect(s.address).toBe("Dhaka");
        expect(s.nameConfirmedAt).not.toBeNull();
        expect((await prisma.user.findUniqueOrThrow({ where: { id: ali.userId } })).displayName).toBe("Ali Hasan");
        expect((await prisma.attendanceRecord.findFirstOrThrow({ where: { studentId: ali.id } })).studentName).toBe("Ali Hasan");
        expect((await prisma.homeworkSubmission.findFirstOrThrow({ where: { studentUid: ali.userId } })).studentName).toBe("Ali Hasan");
        expect((await prisma.studentLeaveRequest.findFirstOrThrow({ where: { studentUid: ali.userId } })).studentName).toBe("Ali Hasan");
        // Baki untouched
        expect((await prisma.user.findUniqueOrThrow({ where: { id: baki.userId } })).displayName).toBe("Baki Billah");
    });

    it("lets a student confirm an English name directly", async () => {
        const { POST } = await import("@/app/api/student/name-confirm/route");
        session = asStudent(baki.userId, "2");
        expect((await POST(req("/api/student/name-confirm", "POST"))).status).toBe(200);
        expect((await prisma.batchStudent.findUniqueOrThrow({ where: { id: baki.id } })).nameConfirmedAt).not.toBeNull();
    });
});

describe("All Batch Info dates", () => {
    it("stores date-only values per course and supports an open-ended batch", async () => {
        const { GET, PATCH } = await import("@/app/api/batch-info/dates/route");
        const url = "/api/batch-info/dates";
        const otherCourse = "other-dates-course";
        await prisma.course.create({ data: { id: otherCourse, slug: otherCourse, name: "Other Course" } });
        await prisma.batch.create({ data: { courseId: otherCourse, name: BATCH } });

        session = admin;
        const dates = { batchName: BATCH, startDate: "2024-02-29", endDate: null };
        expect(await (await GET(req(url, "GET"))).json()).toEqual([
            { name: BATCH, startDate: null, endDate: null },
        ]);
        expect((await PATCH(req(url, "PATCH", { ...dates, startDate: "2025-02-29" }))).status).toBe(400);
        expect((await PATCH(req(url, "PATCH", { ...dates, endDate: "2024-02-28" }))).status).toBe(400);
        expect((await PATCH(req(url, "PATCH", dates))).status).toBe(200);
        expect((await PATCH(req(url, "PATCH", { ...dates, endDate: "2024-06-01" }))).status).toBe(200);

        session = { ...admin, role: "teacher" };
        expect(await (await GET(req(url, "GET"))).json()).toEqual([
            { name: BATCH, startDate: "2024-02-29", endDate: "2024-06-01" },
        ]);
        expect((await PATCH(req(url, "PATCH", dates))).status).toBe(403);

        session = { ...admin, courseId: otherCourse };
        expect(await (await GET(req(url, "GET"))).json()).toEqual([
            { name: BATCH, startDate: null, endDate: null },
        ]);
        expect(await prisma.batchStudent.count({ where: { courseId: COURSE, batchName: BATCH } })).toBe(2);
    });
});

describe("All Batch Info save", () => {
    const row = (id: string, roll: string, name: string, phone: string) => ({ id, roll, name, phone, courseStatus: "Running" });

    it("swaps two rolls without losing anyone's records", async () => {
        const { POST } = await import("@/app/api/batch-info/bulk/route");
        session = admin;
        const res = await POST(req("/api/batch-info/bulk", "POST", {
            batchName: BATCH,
            batchType: "Running",
            students: [row(ali.id, "2", "Ali Hasan", "01711111111"), row(baki.id, "1", "Baki Billah", "1722222222")],
        }));
        expect(res.status).toBe(200);

        const a = await prisma.batchStudent.findUniqueOrThrow({ where: { id: ali.id } });
        const b = await prisma.batchStudent.findUniqueOrThrow({ where: { id: baki.id } });
        expect([a.roll, b.roll]).toEqual(["2", "1"]);
        expect(b.phone).toBe("01722222222");
        expect((await prisma.user.findUniqueOrThrow({ where: { id: ali.userId } })).studentRoll).toBe("2");
        expect((await prisma.user.findUniqueOrThrow({ where: { id: baki.userId } })).studentRoll).toBe("1");
        expect((await prisma.homeworkSubmission.findFirstOrThrow({ where: { studentUid: ali.userId } })).studentRoll).toBe("2");
        expect((await prisma.homeworkSubmission.findFirstOrThrow({ where: { studentUid: baki.userId } })).studentRoll).toBe("1");
        expect((await prisma.attendanceRecord.findFirstOrThrow({ where: { studentId: ali.id } })).roll).toBe("2");
        expect((await prisma.studentLeaveRequest.findFirstOrThrow({ where: { studentUid: baki.userId } })).studentRoll).toBe("1");
        expect(await prisma.attendanceRecord.count()).toBe(2);
    });

    it("renames from the sheet and updates the copies", async () => {
        const { POST } = await import("@/app/api/batch-info/bulk/route");
        session = admin;
        const res = await POST(req("/api/batch-info/bulk", "POST", {
            batchName: BATCH,
            batchType: "Running",
            students: [row(ali.id, "2", "Ali Hasan", "01711111111"), row(baki.id, "1", "Baki Billah Khan", "01722222222")],
        }));
        expect(res.status).toBe(200);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: baki.userId } })).displayName).toBe("Baki Billah Khan");
        expect((await prisma.attendanceRecord.findFirstOrThrow({ where: { studentId: baki.id } })).studentName).toBe("Baki Billah Khan");
    });

    it("refuses duplicate rolls", async () => {
        const { POST } = await import("@/app/api/batch-info/bulk/route");
        session = admin;
        const res = await POST(req("/api/batch-info/bulk", "POST", {
            batchName: BATCH,
            batchType: "Running",
            students: [row(ali.id, "1", "Ali Hasan", ""), row(baki.id, "1", "Baki", "")],
        }));
        expect(res.status).toBe(400);
        expect((await prisma.batchStudent.findUniqueOrThrow({ where: { id: ali.id } })).roll).toBe("2");
    });

    it("never lets a new batch overwrite an existing one", async () => {
        const { POST } = await import("@/app/api/batch-info/bulk/route");
        session = admin;
        const add = (batchName: string) => POST(req("/api/batch-info/bulk", "POST", {
            batchName, batchType: "Running", isNew: true, students: [{ roll: "50", name: "New\u0000 Student" }, { roll: "51", name: "Other" }],
        }));
        const refused = await add(` ${BATCH.toLowerCase()} `);
        expect(refused.status).toBe(409);
        expect((await refused.json()).error).toContain(BATCH);
        expect(await prisma.batchStudent.count({ where: { batchName: BATCH } })).toBe(2);

        expect((await add(" B-02 ")).status).toBe(200);
        const rows = await prisma.batchStudent.findMany({ where: { batchName: "B-02" }, orderBy: { roll: "asc" } });
        expect(rows.map((r) => r.name)).toEqual(["New Student", "Other"]);
    });
});

describe("homework submit", () => {
    it("treats a resent request as the same submission", async () => {
        const { POST } = await import("@/app/api/homework/route");
        session = { id: ali.userId, role: "student", courseId: COURSE, displayName: "Ali", email: "x@t.local", studentBatchName: BATCH, studentRoll: "2" };
        const send = async (storagePath: string) =>
            (await (await POST(req("/api/homework", "POST", { teacherName: "T", subject: "S", storagePath, files: [{ storagePath }] }))).json()).id;
        const first = await send("uploads/homework/u/1_a.pdf");
        expect(await send("uploads/homework/u/1_a.pdf")).toBe(first);
        expect(await send("uploads/homework/u/2_b.pdf")).not.toBe(first);
    });
});

describe("batch form Approve all", () => {
    it("approves every pending submission of the batch", async () => {
        const form = await prisma.batchForm.create({ data: { courseId: COURSE, batchName: BATCH, formSlug: "slug-1" } });
        const base = { courseId: COURSE, batchFormId: form.id, batchName: BATCH };
        await prisma.studentFormSubmission.create({ data: { ...base, roll: "1", name: "Baki", phone: "01733333333", bloodGroup: "O+", presentAddress: "Mirpur" } });
        await prisma.studentFormSubmission.create({ data: { ...base, roll: "2", name: "Ali", phone: "01711111111", bloodGroup: "A+" } });

        const { POST } = await import("@/app/api/admin/student-form-submissions/bulk/route");
        session = admin;
        const res = await POST(req("/api/admin/student-form-submissions/bulk", "POST", { action: "approve", batchName: BATCH }));
        const data = await res.json();
        expect(data.done).toBe(2);
        expect(await prisma.studentFormSubmission.count({ where: { status: "approved" } })).toBe(2);

        const b = await prisma.batchStudent.findUniqueOrThrow({ where: { id: baki.id } });
        expect(b.bloodGroup).toBe("O+");
        expect(b.address).toBe("Mirpur");
        expect(b.phone).toBe("01733333333");
        expect(b.name).toBe("Baki Billah Khan"); // roster name kept
        expect((await prisma.studentLeaveRequest.findFirstOrThrow({ where: { studentUid: baki.userId } })).studentPhone).toBe("01733333333");
    });
});
