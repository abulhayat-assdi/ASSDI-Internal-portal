export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import type { AttendanceStatus, Prisma } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin } from "@/lib/auth";
import {
    ROLL_CALL_EXCLUDED_STATUSES,
    SESSION_KIND_LABELS,
    dhakaTime,
    isValidDate,
    today,
} from "@/lib/attendance";
import {
    countStatuses,
    createSessionSchema,
    dedupeRecords,
    distinctSubjects,
    sessionRuleError,
    updateSessionSchema,
} from "@/lib/attendanceSession";
import { logActivity } from "@/lib/activityLog";
import bcrypt from "bcryptjs";
import { MINUTE, isOverLimit, limitFromEnv, recordAttempt } from "@/lib/rateLimit";

type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

/** Taking a roll call is a teaching task; the report side is a separate permission. */
function canTakeAttendance(user: SessionUser) {
    return (
        isAdmin(user) ||
        hasRequiredPermission(user, "attendance") ||
        hasRequiredPermission(user, "admin_attendance")
    );
}

/** Removing a whole roll call (and its corrections) is an admin decision. */
function canDeleteSession(user: SessionUser) {
    return isAdmin(user) || hasRequiredPermission(user, "admin_attendance");
}

const sessionInclude = {
    records: {
        orderBy: { roll: "asc" },
        select: { studentId: true, roll: true, studentName: true, status: true, note: true },
    },
} satisfies Prisma.AttendanceSessionInclude;

type SessionWithRecords = Prisma.AttendanceSessionGetPayload<{ include: typeof sessionInclude }>;

/** One session as the roll-call page reads it: its records plus per-status counts. */
function toDto(s: SessionWithRecords) {
    return { ...s, counts: countStatuses(s.records) };
}

function badRequest(error: string) {
    return NextResponse.json({ error }, { status: 400 });
}

/** Thrown inside a write transaction so nothing is kept when no valid student was sent. */
class NoStudentsError extends Error {}

/**
 * The teacher who signs a roll call proves it with their own password. The
 * screen usually lives on a shared device, so the signed-in session says who
 * may reach it while these two say whose name goes on the record. Capped per
 * teacher so a password cannot be brute-forced from the classroom.
 */
async function verifyTeacher(courseId: string, teacherId: string, password: string) {
    // Only wrong passwords count: a teacher saves many roll calls a day.
    const limitKey = `attendance-teacher:${teacherId}`;
    if (isOverLimit(limitKey, limitFromEnv("ATTENDANCE_TEACHER", 10))) {
        return {
            error: NextResponse.json(
                { error: "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" },
                { status: 429 }
            ),
        } as const;
    }
    const teacher = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.user.findFirst({
            where: { id: teacherId, courseId, role: { in: ["teacher", "admin"] }, deletedAt: null },
            select: { id: true, displayName: true, passwordHash: true, role: true },
        })
    );
    if (!teacher || !(await bcrypt.compare(password, teacher.passwordHash))) {
        recordAttempt(limitKey, 10 * MINUTE);
        return {
            error: NextResponse.json({ error: "শিক্ষকের পাসওয়ার্ড সঠিক নয়।" }, { status: 401 }),
        } as const;
    }
    return { teacher } as const;
}

/**
 * Writes a session's records: only students who really are in the batch and
 * on the roll call (a stale tab or a hand-made request must not write records
 * for someone else's batch). Replaces the existing set, except for students
 * who went Incomplete / Expelled since — re-saving must not erase what they
 * already have on record. Returns how many records were written.
 */
async function replaceRecords(
    tx: Prisma.TransactionClient,
    courseId: string,
    batchId: string,
    sessionId: string,
    records: { studentId: string; status: AttendanceStatus; note: string }[]
) {
    const unique = dedupeRecords(records);
    const students = await tx.batchStudent.findMany({
        where: {
            courseId,
            batchId,
            id: { in: unique.map((r) => r.studentId) },
            courseStatus: { notIn: [...ROLL_CALL_EXCLUDED_STATUSES] },
        },
        select: { id: true, roll: true, name: true },
    });
    const byId = new Map(students.map((s) => [s.id, s]));

    await tx.attendanceRecord.deleteMany({
        where: {
            sessionId,
            student: { courseStatus: { notIn: [...ROLL_CALL_EXCLUDED_STATUSES] } },
        },
    });
    const rows = unique
        .filter((r) => byId.has(r.studentId))
        .map((r) => ({
            courseId,
            sessionId,
            studentId: r.studentId,
            roll: byId.get(r.studentId)!.roll,
            studentName: byId.get(r.studentId)!.name,
            status: r.status,
            note: r.note,
        }));
    await tx.attendanceRecord.createMany({ data: rows });
    return rows.length;
}

function kindAndTopic(kind: keyof typeof SESSION_KIND_LABELS, subject: string) {
    return `${SESSION_KIND_LABELS[kind]}${subject ? ` (${subject})` : ""}`;
}

/**
 * GET /api/attendance/sessions
 *
 * - `?id=`                 → `{ session }` one roll call with its records and counts.
 * - `?batchName=&date=`    → `{ sessions, recentSubjects, canDelete }` every roll call
 *                            of that batch on that day (oldest first) with records and counts.
 * - `?batchName=&from=&to=` (all optional, no `date`) → `{ sessions }` range list with
 *                            `_count.records` only, newest first, max 400.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canTakeAttendance(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const batchName = searchParams.get("batchName");
    const date = searchParams.get("date");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        if (id) {
            const session = await tx.attendanceSession.findFirst({
                where: { id, courseId },
                include: sessionInclude,
            });
            if (!session) return NextResponse.json({ error: "রোল কল পাওয়া যায়নি।" }, { status: 404 });
            return NextResponse.json({ session: toDto(session) });
        }

        if (date) {
            if (!batchName) return badRequest("batchName is required with date");
            if (!isValidDate(date)) return badRequest("date must be YYYY-MM-DD");
            const sessions = await tx.attendanceSession.findMany({
                where: { courseId, batchName, date },
                orderBy: [{ takenAt: "asc" }, { createdAt: "asc" }],
                include: sessionInclude,
            });
            // Topics this batch had lately, offered as suggestions for a new Class.
            const recent = await tx.attendanceSession.findMany({
                where: { courseId, batchName, kind: "CLASS", subject: { not: "" } },
                orderBy: { takenAt: "desc" },
                take: 200,
                select: { subject: true },
            });
            return NextResponse.json({
                sessions: sessions.map(toDto),
                recentSubjects: distinctSubjects(recent.map((r) => r.subject)),
                canDelete: canDeleteSession(user),
            });
        }

        const sessions = await tx.attendanceSession.findMany({
            where: {
                courseId,
                ...(batchName ? { batchName } : {}),
                ...(from || to
                    ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
                    : {}),
            },
            orderBy: [{ date: "desc" }, { batchName: "asc" }, { takenAt: "desc" }],
            take: 400,
            include: { _count: { select: { records: true } } },
        });
        return NextResponse.json({ sessions });
    });
}

/**
 * POST /api/attendance/sessions — take a new roll call.
 *
 * Every save is a new session (Class or Practice); a batch can have any
 * number a day. The teacher present picks their own name and confirms with
 * their password, and that is the name stored on the record. The time it
 * was taken is the server's clock, never the client's.
 */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canTakeAttendance(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const parsed = createSessionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "ইনপুট সঠিক নয়।");
    const { batchName, date, kind, records, teacherId, teacherPassword } = parsed.data;
    const subject = parsed.data.subject.trim();
    const note = parsed.data.note.trim();

    const ruleError = sessionRuleError({ date, kind, subject }, today());
    if (ruleError) return badRequest(ruleError);

    const verified = await verifyTeacher(courseId, teacherId, teacherPassword);
    if ("error" in verified) return verified.error;
    const { teacher } = verified;

    try {
        const session = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            // Completed (archived) batches no longer take roll call.
            const batch = await tx.batch.findFirst({ where: { courseId, name: batchName, status: "active" } });
            if (!batch) return null;

            const created = await tx.attendanceSession.create({
                data: {
                    courseId,
                    batchId: batch.id,
                    batchName: batch.name,
                    date,
                    kind,
                    subject,
                    note,
                    takenAt: new Date(),
                    takenByUid: teacher.id,
                    takenByName: teacher.displayName,
                },
            });
            const written = await replaceRecords(tx, courseId, batch.id, created.id, records);
            if (written === 0) throw new NoStudentsError();

            await logActivity(tx, {
                courseId,
                actorUid: teacher.id,
                actorRole: teacher.role === "admin" ? "ADMIN" : "TEACHER",
                actionType: "ATTENDANCE_MARKED",
                targetType: "attendance_session",
                targetId: created.id,
                description: `${teacher.displayName} ${batch.name} ব্যাচের ${date} ${dhakaTime(created.takenAt)} এর ${kindAndTopic(kind, subject)} অ্যাটেনডেন্স নিয়েছেন`,
            });

            return tx.attendanceSession.findUnique({ where: { id: created.id }, include: sessionInclude });
        });

        if (!session) return NextResponse.json({ error: "ব্যাচ পাওয়া যায়নি।" }, { status: 404 });
        return NextResponse.json({ session: toDto(session) });
    } catch (error) {
        if (error instanceof NoStudentsError) return badRequest("এই ব্যাচের কোনো ছাত্র তালিকায় নেই।");
        console.error("Failed to save attendance:", error);
        return NextResponse.json({ error: "অ্যাটেনডেন্স সেভ করা যায়নি।" }, { status: 500 });
    }
}

/**
 * PUT /api/attendance/sessions — correct an existing roll call.
 *
 * Records, kind, topic and note can change; the date, the time it was taken
 * and the teacher who took it stay. The editing teacher signs with their
 * password too, and is named in the activity log.
 */
export async function PUT(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canTakeAttendance(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const parsed = updateSessionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "ইনপুট সঠিক নয়।");
    const { id, teacherId, teacherPassword, records } = parsed.data;

    const existing = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.attendanceSession.findFirst({
            where: { id, courseId },
            select: { id: true, kind: true, subject: true, note: true, batchId: true, batchName: true, date: true },
        })
    );
    if (!existing) return NextResponse.json({ error: "রোল কল পাওয়া যায়নি।" }, { status: 404 });

    const kind = parsed.data.kind ?? existing.kind;
    const subject = (parsed.data.subject ?? existing.subject).trim();
    const note = (parsed.data.note ?? existing.note).trim();
    const ruleError = sessionRuleError({ kind, subject }, today());
    if (ruleError) return badRequest(ruleError);

    const verified = await verifyTeacher(courseId, teacherId, teacherPassword);
    if ("error" in verified) return verified.error;
    const { teacher } = verified;

    try {
        const session = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            // Same rule as taking one: completed (archived) batches are closed.
            const batch = await tx.batch.findFirst({
                where: { courseId, id: existing.batchId, status: "active" },
                select: { id: true },
            });
            if (!batch) return null;

            // takenAt / takenBy stay as they were: they record who took the roll call and when.
            await tx.attendanceSession.update({ where: { id }, data: { kind, subject, note } });
            if (records) {
                const written = await replaceRecords(tx, courseId, batch.id, id, records);
                if (written === 0) throw new NoStudentsError();
            }

            await logActivity(tx, {
                courseId,
                actorUid: teacher.id,
                actorRole: teacher.role === "admin" ? "ADMIN" : "TEACHER",
                actionType: "ATTENDANCE_EDITED",
                targetType: "attendance_session",
                targetId: id,
                description: `${teacher.displayName} ${existing.batchName} ব্যাচের ${existing.date} তারিখের ${kindAndTopic(kind, subject)} অ্যাটেনডেন্স সংশোধন করেছেন`,
            });

            return tx.attendanceSession.findUnique({ where: { id }, include: sessionInclude });
        });

        if (!session) {
            return NextResponse.json({ error: "ব্যাচটি আর চালু নেই — সংশোধন করা যাবে না।" }, { status: 409 });
        }
        return NextResponse.json({ session: toDto(session) });
    } catch (error) {
        if (error instanceof NoStudentsError) return badRequest("এই ব্যাচের কোনো ছাত্র তালিকায় নেই।");
        console.error("Failed to update attendance:", error);
        return NextResponse.json({ error: "অ্যাটেনডেন্স সংশোধন করা যায়নি।" }, { status: 500 });
    }
}

/**
 * DELETE /api/attendance/sessions?id= — remove a roll call taken by mistake.
 * Its records and correction requests go with it. Admin / admin_attendance only.
 */
export async function DELETE(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canDeleteSession(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return badRequest("id is required");

    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const existing = await tx.attendanceSession.findFirst({
            where: { id, courseId },
            select: { id: true, kind: true, subject: true, batchName: true, date: true, takenAt: true },
        });
        if (!existing) return NextResponse.json({ error: "রোল কল পাওয়া যায়নি।" }, { status: 404 });

        await tx.attendanceSession.delete({ where: { id } });
        await logActivity(tx, {
            courseId,
            actorUid: user.id,
            actorRole: isAdmin(user) ? "ADMIN" : "TEACHER",
            actionType: "ATTENDANCE_DELETED",
            targetType: "attendance_session",
            targetId: id,
            description: `${user.displayName} ${existing.batchName} ব্যাচের ${existing.date} ${dhakaTime(existing.takenAt)} এর ${kindAndTopic(existing.kind, existing.subject)} অ্যাটেনডেন্স মুছে ফেলেছেন`,
        });
        return NextResponse.json({ ok: true });
    });
}
