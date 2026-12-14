export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin } from "@/lib/auth";
import type { AttendanceSessionKind, AttendanceStatus } from "@prisma/client";
import {
    LOW_ATTENDANCE_THRESHOLD,
    ROLL_CALL_EXCLUDED_STATUSES,
    dhakaTime,
    isLowAttendance,
    isValidDate,
    tally,
    today,
    type AttendanceTally,
} from "@/lib/attendance";
import {
    compareSessions,
    fieldTotalsByStudent,
    kindSplit,
    topicSummary,
    type FieldTotals,
    type TopicRow,
} from "@/lib/attendanceReport";
import { fieldTrips, isLeavePortalActive } from "@/lib/leavePortal/feed";

export interface StudentAttendanceSummary {
    studentId: string;
    roll: string;
    name: string;
    batchName: string;
    tally: AttendanceTally;
    /** Class vs Practice. */
    byKind: Record<AttendanceSessionKind, AttendanceTally>;
    /** Field Practical from the leave portal: trips and minutes outside. */
    field: FieldTotals;
    low: boolean;
}

export interface SessionSummaryRow {
    id: string;
    date: string;
    time: string;
    batchName: string;
    kind: AttendanceSessionKind;
    subject: string;
    takenByName: string;
    note: string;
    counts: Record<AttendanceStatus, number>;
}

/**
 * GET /api/attendance/summary?batchName=&from=&to=&threshold=&includeArchived=&detail=1
 *
 * Running batches only, unless `includeArchived=1`: a completed batch keeps
 * all of its attendance, but it is history and stays out of the everyday
 * numbers until someone asks for it.
 *
 * Per-student totals for the report screen, counted per session (a batch can
 * hold several Class and Practice sessions a day), split Class vs Practice,
 * plus Field Practical trips from the leave portal and a topic-wise table.
 * `detail=1` also returns every session and every student's status in it, for
 * the Excel export.
 *
 * Rolls the records up in memory rather than in SQL because a course is a few
 * hundred students over a few hundred sessions — small enough that one
 * indexed read beats a groupBy plus a second query to name the rows.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdmin(user) && !hasRequiredPermission(user, "admin_attendance") && !hasRequiredPermission(user, "attendance")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const { searchParams } = new URL(req.url);
    const batchName = searchParams.get("batchName");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
        return NextResponse.json({ error: "from / to must be YYYY-MM-DD" }, { status: 400 });
    }
    const includeArchived = searchParams.get("includeArchived") === "1";
    const detail = searchParams.get("detail") === "1";
    const thresholdRaw = Number(searchParams.get("threshold"));
    const threshold =
        Number.isFinite(thresholdRaw) && thresholdRaw > 0 && thresholdRaw <= 100
            ? thresholdRaw
            : LOW_ATTENDANCE_THRESHOLD;

    const dateFilter =
        from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};

    const batchFilter = includeArchived ? {} : { batch: { status: "active" as const } };

    const data = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const sessions = await tx.attendanceSession.findMany({
            where: { courseId, ...(batchName ? { batchName } : {}), ...dateFilter, ...batchFilter },
            select: {
                id: true,
                date: true,
                batchName: true,
                kind: true,
                subject: true,
                takenAt: true,
                takenByName: true,
                note: true,
            },
        });
        const sessionIds = sessions.map((s) => s.id);

        // Students first, so somebody who has never been marked still shows up
        // with an empty row instead of quietly vanishing from the report.
        const students = await tx.batchStudent.findMany({
            // The same students the roll call lists — which also keeps a
            // completed batch's (now "Completed") students in its report.
            where: {
                courseId,
                ...(batchName ? { batchName } : {}),
                ...batchFilter,
                courseStatus: { notIn: [...ROLL_CALL_EXCLUDED_STATUSES] },
            },
            select: { id: true, roll: true, name: true, batchName: true },
        });

        const records = sessionIds.length
            ? await tx.attendanceRecord.findMany({
                  where: { courseId, sessionId: { in: sessionIds } },
                  select: { sessionId: true, studentId: true, status: true, note: true },
              })
            : [];
        return { sessions, students, records };
    });
    const { sessions, students, records } = data;

    // Field Practical lives in the leave portal: read it outside the transaction.
    const leavePortal = await isLeavePortalActive(courseId);
    let fieldByStudent = new Map<string, FieldTotals>();
    if (leavePortal && students.length) {
        const rangeFrom = from || sessions.reduce((min, s) => (s.date < min ? s.date : min), today());
        const trips = await fieldTrips(courseId, students.map((s) => s.id), rangeFrom, to || today());
        fieldByStudent = fieldTotalsByStudent(trips);
    }

    const sessionById = new Map(sessions.map((s) => [s.id, s]));
    const byStudent = new Map<string, { kind: AttendanceSessionKind; status: AttendanceStatus }[]>();
    const topicItems: { sessionId: string; kind: AttendanceSessionKind; subject: string; status: AttendanceStatus }[] = [];
    for (const r of records) {
        const s = sessionById.get(r.sessionId);
        if (!s) continue;
        const item = { kind: s.kind, status: r.status };
        const list = byStudent.get(r.studentId);
        if (list) list.push(item);
        else byStudent.set(r.studentId, [item]);
        topicItems.push({ sessionId: s.id, kind: s.kind, subject: s.subject, status: r.status });
    }

    const summaries: StudentAttendanceSummary[] = students
        .map((s) => {
            const items = byStudent.get(s.id) ?? [];
            const t = tally(items.map((i) => i.status));
            return {
                studentId: s.id,
                roll: s.roll,
                name: s.name,
                batchName: s.batchName,
                tally: t,
                byKind: kindSplit(items),
                field: fieldByStudent.get(s.id) ?? { trips: 0, minutes: 0 },
                low: isLowAttendance(t, threshold),
            };
        })
        .sort(
            (a, b) =>
                a.batchName.localeCompare(b.batchName, undefined, { numeric: true }) ||
                a.roll.localeCompare(b.roll, undefined, { numeric: true })
        );

    const measured = summaries.filter((s) => s.tally.percentage !== null);
    const courseAverage = measured.length
        ? Math.round((measured.reduce((sum, s) => sum + s.tally.percentage!, 0) / measured.length) * 10) / 10
        : null;

    const topics: TopicRow[] = topicSummary(topicItems);

    let sessionRows: SessionSummaryRow[] | undefined;
    let statusRows: { sessionId: string; studentId: string; status: AttendanceStatus; note: string }[] | undefined;
    if (detail) {
        const counts = new Map<string, Record<AttendanceStatus, number>>();
        for (const r of records) {
            const c = counts.get(r.sessionId) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, FIELD: 0 };
            c[r.status]++;
            counts.set(r.sessionId, c);
        }
        sessionRows = [...sessions].sort(compareSessions).map((s) => ({
            id: s.id,
            date: s.date,
            time: dhakaTime(s.takenAt),
            batchName: s.batchName,
            kind: s.kind,
            subject: s.subject,
            takenByName: s.takenByName,
            note: s.note,
            counts: counts.get(s.id) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, FIELD: 0 },
        }));
        statusRows = records.map((r) => ({ sessionId: r.sessionId, studentId: r.studentId, status: r.status, note: r.note }));
    }

    return NextResponse.json({
        summaries,
        topics,
        leavePortal,
        threshold,
        totals: {
            sessions: sessions.length,
            classSessions: sessions.filter((s) => s.kind === "CLASS").length,
            practiceSessions: sessions.filter((s) => s.kind === "PRACTICE").length,
            days: new Set(sessions.map((s) => `${s.batchName}::${s.date}`)).size,
            students: summaries.length,
            lowCount: summaries.filter((s) => s.low).length,
            courseAverage,
            fieldTrips: summaries.reduce((n, s) => n + s.field.trips, 0),
            fieldMinutes: summaries.reduce((n, s) => n + s.field.minutes, 0),
        },
        ...(detail ? { sessions: sessionRows, records: statusRows } : {}),
    });
}
