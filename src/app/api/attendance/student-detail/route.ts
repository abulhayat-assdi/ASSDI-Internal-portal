export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import type { AttendanceStatus } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin } from "@/lib/auth";
import { dhakaDate, dhakaTime, isValidDate, tally, today } from "@/lib/attendance";
import { compareSessions, fieldTotals, kindSplit, topicSummary } from "@/lib/attendanceReport";
import { currentStreak, longestStreaks } from "@/lib/emailAlerts/streak";
import { fieldTrips, isLeavePortalActive, leaveDays } from "@/lib/leavePortal/feed";
import { studentLeaveHistory } from "@/lib/leavePortal/history";

/** Every Dhaka date from `from` to `to`, inclusive (capped so a bad range can't run away). */
function datesBetween(from: string, to: string, cap = 400): string[] {
    const out: string[] = [];
    const d = new Date(`${from}T00:00:00Z`);
    while (out.length < cap) {
        const s = d.toISOString().slice(0, 10);
        if (s > to) break;
        out.push(s);
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
}

interface DayLeave {
    id: string;
    source: "portal" | "local";
    status: string;
    reason: string;
    official: boolean;
    start: string;
    end: string;
    lateMinutes: number | null;
}

interface DayTrip {
    exitTime: string;
    entryTime: string | null;
    /** Exit date when the entry is on another day. */
    entryDate: string | null;
    minutes: number;
    official: boolean;
    reason: string;
}

/**
 * GET /api/attendance/student-detail?id=<batchStudentId>&from=&to=
 *
 * Everything about one student's attendance, for the admin's verification
 * page: every session of their batch in the range with their status, who
 * took it and notes; Class vs Practice; topic-wise; streaks; correction
 * requests; email alerts about them; and, from the leave portal, leave
 * windows and gate exit → entry times (Field Practical).
 *
 * The range defaults to the batch's whole period: its first session to today.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (
        !isAdmin(user) &&
        !hasRequiredPermission(user, "admin_attendance") &&
        !hasRequiredPermission(user, "attendance") &&
        // The reports page links here too.
        !hasRequiredPermission(user, "reports")
    ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    const data = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const student = await tx.batchStudent.findFirst({
            where: { id, courseId },
            select: {
                id: true,
                batchId: true,
                batchName: true,
                roll: true,
                name: true,
                phone: true,
                email: true,
                photo: true,
                courseStatus: true,
                guardianName: true,
                guardianPhone: true,
                guardianEmail: true,
                batch: { select: { status: true } },
            },
        });
        if (!student) return null;

        const first = await tx.attendanceSession.findFirst({
            where: { courseId, batchId: student.batchId },
            orderBy: [{ date: "asc" }],
            select: { date: true },
        });
        const batchStart = first?.date ?? today();
        const from = isValidDate(fromParam) ? fromParam : batchStart;
        const to = isValidDate(toParam) ? toParam : today();

        const [sessions, login] = await Promise.all([
            tx.attendanceSession.findMany({
                where: { courseId, batchId: student.batchId, date: { gte: from, lte: to } },
                select: {
                    id: true,
                    date: true,
                    kind: true,
                    subject: true,
                    takenAt: true,
                    takenByName: true,
                    note: true,
                    records: { where: { studentId: student.id }, select: { status: true, note: true } },
                },
            }),
            tx.user.findFirst({
                where: {
                    courseId,
                    role: "student",
                    deletedAt: null,
                    studentBatchName: student.batchName,
                    studentRoll: student.roll,
                },
                select: { email: true },
            }),
        ]);

        const emails = [login?.email, student.email, student.guardianEmail]
            .filter((e): e is string => Boolean(e && e.includes("@")))
            .map((e) => e.trim().toLowerCase());

        const [corrections, emailLogs, localLeaves] = await Promise.all([
            tx.attendanceCorrectionRequest.findMany({
                where: { courseId, studentId: student.id },
                orderBy: { createdAt: "desc" },
                include: { session: { select: { kind: true, subject: true, takenAt: true } } },
            }),
            tx.emailLog.findMany({
                where: {
                    courseId,
                    OR: [
                        { dedupeKey: { contains: student.id } },
                        ...(emails.length ? [{ recipients: { hasSome: emails } }] : []),
                    ],
                },
                orderBy: { createdAt: "desc" },
                take: 200,
                select: { id: true, kind: true, subject: true, status: true, recipients: true, createdAt: true },
            }),
            tx.studentLeaveRequest.findMany({
                where: {
                    courseId,
                    studentBatchName: student.batchName,
                    studentRoll: student.roll,
                    startDate: { lte: to },
                    endDate: { gte: from },
                },
                orderBy: { startDate: "desc" },
            }),
        ]);

        return { student, batchStart, from, to, sessions, corrections, emailLogs, localLeaves };
    });
    if (!data) return NextResponse.json({ error: "ছাত্র পাওয়া যায়নি।" }, { status: 404 });

    const { student, from, to } = data;

    // Leave portal data lives outside our database; each call returns empty when it is off.
    const leavePortal = await isLeavePortalActive(courseId);
    let trips: Awaited<ReturnType<typeof fieldTrips>> = [];
    let portalLeaveDays = new Map<string, Set<string>>();
    let history: Awaited<ReturnType<typeof studentLeaveHistory>> = [];
    if (leavePortal) {
        [trips, portalLeaveDays, history] = await Promise.all([
            fieldTrips(courseId, [student.id], from, to),
            leaveDays(courseId, [student.id], from, to),
            studentLeaveHistory(courseId, student.id, from, to),
        ]);
    }

    // ---- Sessions -------------------------------------------------------
    const sessions = [...data.sessions].sort(compareSessions).map((s) => {
        const rec = s.records[0];
        return {
            id: s.id,
            date: s.date,
            time: dhakaTime(s.takenAt),
            takenAt: s.takenAt.toISOString(),
            kind: s.kind,
            subject: s.subject,
            takenByName: s.takenByName,
            sessionNote: s.note,
            status: (rec?.status ?? null) as AttendanceStatus | null,
            note: rec?.note ?? "",
        };
    });
    const marked = sessions.filter((s): s is typeof s & { status: AttendanceStatus } => s.status !== null);

    // ---- Leave windows --------------------------------------------------
    const leaves: DayLeave[] = leavePortal
        ? history.map((h) => ({
              id: h.id,
              source: "portal" as const,
              status: h.status,
              reason: h.reason,
              official: h.official,
              start: `${dhakaDate(h.startAt)} ${dhakaTime(h.startAt)}`,
              end: `${dhakaDate(h.endAt)} ${dhakaTime(h.endAt)}`,
              lateMinutes: h.lateMinutes,
          }))
        : data.localLeaves.map((l) => ({
              id: l.id,
              source: "local" as const,
              status: l.status,
              reason: l.reason,
              official: false,
              start: l.startTime ? `${l.startDate} ${l.startTime}` : l.startDate,
              end: l.endTime ? `${l.endDate} ${l.endTime}` : l.endDate,
              lateMinutes: null,
          }));
    const localApproved = data.localLeaves.filter((l) => l.status === "APPROVED");
    const onLeaveDay = (date: string) =>
        leavePortal
            ? Boolean(portalLeaveDays.get(student.id)?.has(date))
            : localApproved.some((l) => l.startDate <= date && date <= l.endDate);

    // ---- Gate movements (exit → entry) ------------------------------------
    const tripsByDay = new Map<string, DayTrip[]>();
    const addTrip = (date: string, t: DayTrip) => {
        const list = tripsByDay.get(date) ?? [];
        list.push(t);
        tripsByDay.set(date, list);
    };
    const historyExits = history.flatMap((h) =>
        h.exits.map((e) => ({ ...e, official: h.official, reason: h.reason }))
    );
    if (historyExits.length) {
        for (const e of historyExits) {
            const date = dhakaDate(e.exitAt);
            const entryDate = e.entryAt ? dhakaDate(e.entryAt) : null;
            addTrip(date, {
                exitTime: dhakaTime(e.exitAt),
                entryTime: e.entryAt ? dhakaTime(e.entryAt) : null,
                entryDate: entryDate && entryDate !== date ? entryDate : null,
                minutes: Math.max(0, Math.round(((e.entryAt ?? new Date()).getTime() - e.exitAt.getTime()) / 60000)),
                official: e.official,
                reason: e.reason,
            });
        }
    } else {
        for (const t of trips) {
            const entryDate = t.entryAt ? dhakaDate(t.entryAt) : null;
            addTrip(t.date, {
                exitTime: dhakaTime(t.exitAt),
                entryTime: t.entryAt ? dhakaTime(t.entryAt) : null,
                entryDate: entryDate && entryDate !== t.date ? entryDate : null,
                minutes: t.minutes,
                official: true,
                reason: t.reason,
            });
        }
    }

    // ---- Day-by-day timeline ----------------------------------------------
    const sessionsByDay = new Map<string, typeof sessions>();
    for (const s of sessions) {
        const list = sessionsByDay.get(s.date) ?? [];
        list.push(s);
        sessionsByDay.set(s.date, list);
    }
    const leaveDayKeys = new Map<string, DayLeave[]>();
    for (const l of leaves) {
        const start = l.start.slice(0, 10) < from ? from : l.start.slice(0, 10);
        const end = l.end.slice(0, 10) > to ? to : l.end.slice(0, 10);
        if (start > end) continue;
        for (const d of datesBetween(start, end)) {
            const list = leaveDayKeys.get(d) ?? [];
            list.push(l);
            leaveDayKeys.set(d, list);
        }
    }
    const allDays = new Set<string>([...sessionsByDay.keys(), ...tripsByDay.keys(), ...leaveDayKeys.keys()]);
    const timeline = [...allDays]
        .filter((d) => d >= from && d <= to)
        .sort((a, b) => b.localeCompare(a))
        .map((date) => {
            const daySessions = sessionsByDay.get(date) ?? [];
            const t = tally(daySessions.flatMap((s) => (s.status ? [s.status] : [])));
            return {
                date,
                sessions: daySessions,
                attended: t.attended,
                counted: t.counted,
                leaves: leaveDayKeys.get(date) ?? [],
                trips: tripsByDay.get(date) ?? [],
            };
        });

    // Oldest first for the chart.
    const chart = [...timeline]
        .filter((d) => d.sessions.length)
        .reverse()
        .map((d) => ({
            date: d.date,
            attended: d.attended,
            missed: d.counted - d.attended,
            percentage: d.counted ? Math.round((d.attended / d.counted) * 1000) / 10 : null,
        }));

    // ---- Streaks ------------------------------------------------------------
    const streakInput = sessions.map((s) => ({ id: s.id, date: s.date, status: s.status, onLeave: onLeaveDay(s.date) }));
    const current = currentStreak([...streakInput].reverse());
    const longest = longestStreaks(streakInput);

    const field = fieldTotals(trips);

    return NextResponse.json({
        student: {
            id: student.id,
            name: student.name,
            roll: student.roll,
            batchName: student.batchName,
            batchStatus: student.batch.status,
            courseStatus: student.courseStatus,
            phone: student.phone,
            email: student.email,
            photo: student.photo,
            guardianName: student.guardianName,
            guardianPhone: student.guardianPhone,
            guardianEmail: student.guardianEmail,
        },
        range: { from, to, batchStart: data.batchStart },
        leavePortal,
        tally: tally(marked.map((s) => s.status)),
        byKind: kindSplit(marked),
        topics: topicSummary(marked.map((s) => ({ sessionId: s.id, kind: s.kind, subject: s.subject, status: s.status }))),
        sessionsHeld: sessions.length,
        notRecorded: sessions.length - marked.length,
        field,
        streaks: {
            current: current ? { type: current.type, count: current.count, from: current.startDate, to: current.endDate } : null,
            longest,
        },
        timeline,
        chart,
        leaves,
        corrections: data.corrections.map(({ session, ...c }) => ({
            ...c,
            kind: session?.kind ?? null,
            subject: session?.subject ?? null,
            time: session ? dhakaTime(session.takenAt) : null,
        })),
        emails: data.emailLogs,
    });
}
