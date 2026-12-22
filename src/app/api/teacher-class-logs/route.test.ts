import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { summarizeByTeacher, type ReportClass } from "@/lib/teacherClassReportExport";

// Only the session and the database are faked. Access rules (classLogAccess,
// hasRequiredPermission, isAdmin) are the real ones.

type Row = ReportClass & { courseId: string; subjectId: string; createdAt: Date };
type Where = {
    courseId?: string;
    teacherUid?: string;
    batchName?: string;
    subjectId?: string;
    date?: { gte?: string; lte?: string };
};

const mocks = vi.hoisted(() => ({
    user: null as Record<string, unknown> | null,
    rows: [] as unknown[],
    calls: [] as { where: unknown; take?: number }[],
}));

/** Applies the subset of Prisma `where` these routes use. */
function matches(r: Row, w: Where): boolean {
    return (
        (w.courseId === undefined || r.courseId === w.courseId) &&
        (w.teacherUid === undefined || r.teacherUid === w.teacherUid) &&
        (w.batchName === undefined || r.batchName === w.batchName) &&
        (w.subjectId === undefined || r.subjectId === w.subjectId) &&
        (w.date?.gte === undefined || r.date >= w.date.gte) &&
        (w.date?.lte === undefined || r.date <= w.date.lte)
    );
}

vi.mock("@/lib/db", () => ({
    prisma: {},
    withCourseContext: async (_ctx: unknown, fn: (tx: unknown) => unknown) =>
        fn({
            teacherClassLog: {
                findMany: async (args: { where: Where; take?: number }) => {
                    mocks.calls.push({ where: args.where, take: args.take });
                    const hit = (mocks.rows as Row[]).filter((r) => matches(r, args.where));
                    return args.take === undefined ? hit : hit.slice(0, args.take);
                },
            },
        }),
}));
vi.mock("@/lib/auth", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/auth")>()),
    getSessionUser: async () => mocks.user,
}));
vi.mock("@/lib/activityLog", () => ({ logActivity: async () => undefined }));
vi.mock("@/lib/teacherClassLogDb", () => ({ findOverlappingClass: async () => null }));

import { GET as listLogs } from "./route";
import { GET as summary } from "./summary/route";

const ADMIN = { id: "a1", role: "admin", courseId: "c1", permissions: ["admin_teacher_class_report"] };
const SUPER = { id: "s1", role: "super_admin", courseId: "c1", permissions: [] };
const TEACHER = { id: "t1", role: "teacher", courseId: "c1", permissions: ["teacher_attendance"] };
const ADMIN_NO_PAGE = { id: "a2", role: "admin", courseId: "c1", permissions: ["reports"] };
const STUDENT = { id: "st", role: "student", courseId: "c1", permissions: [] };

/** 620 classes over 3 teachers / 2 batches / 2 subjects in Dec 2026, plus another course's. */
function fixture(): Row[] {
    const rows: Row[] = [];
    for (let i = 0; i < 620; i++) {
        const t = i % 3;
        rows.push({
            id: `r${i}`,
            courseId: "c1",
            teacherUid: `t${t + 1}`,
            teacherName: `Teacher ${t + 1}`,
            batchName: i % 2 ? "Batch 14" : "Batch 15",
            subjectId: i % 4 < 2 ? "s1" : "s2",
            subjectName: i % 4 < 2 ? "Sales" : "Marketing",
            date: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`,
            topic: "T",
            startTime: "09:00",
            endTime: "10:00",
            durationMin: 30 + (i % 5) * 15,
            enteredByAdmin: false,
            enteredByName: "",
            createdAt: new Date("2026-12-01T00:00:00Z"),
        });
    }
    rows.push({ ...rows[0], id: "other-course", courseId: "c2" });
    return rows;
}

const req = (path: string, params: Record<string, string>) =>
    new NextRequest(`http://localhost${path}?${new URLSearchParams(params)}`);

async function list(params: Record<string, string>) {
    const res = await listLogs(req("/api/teacher-class-logs", params));
    return { status: res.status, body: await res.json() };
}

describe("GET /api/teacher-class-logs all=1", () => {
    beforeEach(() => {
        mocks.rows = fixture();
        mocks.calls = [];
    });

    it("lifts the 500 cap for an admin with the report permission, and only then", async () => {
        mocks.user = ADMIN;
        expect((await list({})).body.logs).toHaveLength(500);
        expect(mocks.calls.at(-1)!.take).toBe(500);

        expect((await list({ all: "1" })).body.logs).toHaveLength(620);
        expect(mocks.calls.at(-1)!.take).toBeUndefined();

        // Only the exact value "1" counts.
        for (const all of ["true", "0", "yes", ""]) {
            await list({ all });
            expect(mocks.calls.at(-1)!.take).toBe(500);
        }
    });

    it("works the same for a super admin", async () => {
        mocks.user = SUPER;
        expect((await list({ all: "1" })).body.logs).toHaveLength(620);
    });

    it("keeps every filter and the course scope with all=1", async () => {
        mocks.user = ADMIN;
        const params = { from: "2026-12-05", to: "2026-12-20", teacherUid: "t2", subjectId: "s1", batchName: "Batch 14", all: "1" };
        const { body } = await list(params);
        expect(mocks.calls.at(-1)!.where).toEqual({
            courseId: "c1",
            teacherUid: "t2",
            batchName: "Batch 14",
            subjectId: "s1",
            date: { gte: "2026-12-05", lte: "2026-12-20" },
        });
        const expected = fixture().filter((r) =>
            matches(r, { courseId: "c1", teacherUid: "t2", batchName: "Batch 14", subjectId: "s1", date: { gte: "2026-12-05", lte: "2026-12-20" } })
        );
        expect(body.logs.map((l: Row) => l.id).sort()).toEqual(expected.map((r) => r.id).sort());
        expect(body.logs.length).toBeGreaterThan(0);
    });

    it("cannot widen a teacher's access: own classes only and still capped", async () => {
        mocks.user = TEACHER;
        const { status, body } = await list({ all: "1", teacherUid: "t2" });
        expect(status).toBe(200);
        expect(mocks.calls.at(-1)!.where).toMatchObject({ courseId: "c1", teacherUid: "t1" });
        expect(mocks.calls.at(-1)!.take).toBe(500);
        expect(body.logs.every((l: Row) => l.teacherUid === "t1")).toBe(true);
    });

    it("never lifts the cap for a non-admin, whatever permissions they carry", async () => {
        mocks.user = { id: "st", role: "student", courseId: "c1", permissions: ["teacher_attendance", "admin_teacher_class_report"] };
        await list({ all: "1", teacherUid: "t2" });
        expect(mocks.calls.at(-1)!.where).toMatchObject({ teacherUid: "st" });
        expect(mocks.calls.at(-1)!.take).toBe(500);
    });

    it.each([
        ["an admin without the report or attendance page", ADMIN_NO_PAGE, 403],
        ["a student", STUDENT, 403],
        ["no session", null, 401],
    ])("refuses %s even with all=1", async (_label, user, status) => {
        mocks.user = user;
        expect((await list({ all: "1" })).status).toBe(status);
        expect(mocks.calls).toHaveLength(0);
    });

    it("rejects bad dates before querying", async () => {
        mocks.user = ADMIN;
        expect((await list({ all: "1", from: "2026-13-40" })).status).toBe(400);
        expect(mocks.calls).toHaveLength(0);
    });
});

describe("summary and export cover the same records", () => {
    beforeEach(() => {
        mocks.rows = fixture();
        mocks.calls = [];
        mocks.user = ADMIN;
    });

    it.each([
        [{}],
        [{ from: "2026-12-03", to: "2026-12-18" }],
        [{ teacherUid: "t3" }],
        [{ batchName: "Batch 15", subjectId: "s2" }],
        [{ from: "2026-12-10", to: "2026-12-10", teacherUid: "t1", batchName: "Batch 14", subjectId: "s1" }],
        [{ from: "2027-01-01", to: "2027-01-31" }],
    ])("for filters %o", async (filters: Record<string, string>) => {
        const sumRes = await summary(req("/api/teacher-class-logs/summary", filters));
        const sum = await sumRes.json();
        const summaryWhere = mocks.calls.at(-1)!.where;

        const { body } = await list({ ...filters, all: "1" });
        expect(mocks.calls.at(-1)!.where).toEqual(summaryWhere);

        // What the workbook's Summary sheet computes from the exported classes
        // equals what the on-screen summary shows.
        const fromExport = summarizeByTeacher(body.logs);
        expect(fromExport).toEqual(sum.teachers.map(({ activeDays: _d, ...t }: { activeDays: number }) => t));
        expect(body.logs.length).toBe(sum.totals.classes);
        expect(fromExport.reduce((n, t) => n + t.totalMinutes, 0)).toBe(sum.totals.totalMinutes);
    });
});
