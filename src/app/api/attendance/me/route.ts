export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { LOW_ATTENDANCE_THRESHOLD, dhakaTime, emptyTally, tally, today } from "@/lib/attendance";
import { compareSessions, fieldTotals } from "@/lib/attendanceReport";
import { fieldTrips, isLeavePortalActive } from "@/lib/leavePortal/feed";

function emptyPayload() {
    return {
        tally: emptyTally(),
        entries: [],
        field: { trips: 0, minutes: 0, list: [] },
        leavePortal: false,
        threshold: LOW_ATTENDANCE_THRESHOLD,
    };
}

/**
 * GET /api/attendance/me — the signed-in student's own attendance, one entry
 * per session (a day can have several: Classes with a topic and Practice
 * sessions), newest first. Also the student's Field Practical trips from the
 * leave portal over the same range.
 *
 * Scoped to the batch and roll on the session, never to an id from the
 * query string, so one student cannot read another's record.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const courseId = user.courseId;
    const { studentBatchName, studentRoll } = user;

    if (!studentBatchName || !studentRoll) {
        return NextResponse.json(emptyPayload());
    }

    const found = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const student = await tx.batchStudent.findUnique({
            where: { courseId_batchName_roll: { courseId, batchName: studentBatchName, roll: studentRoll } },
            select: { id: true },
        });
        if (!student) return null;

        const records = await tx.attendanceRecord.findMany({
            where: { courseId, studentId: student.id },
            select: {
                status: true,
                note: true,
                session: { select: { id: true, date: true, kind: true, subject: true, takenAt: true } },
            },
        });
        return { studentId: student.id, records };
    });
    if (!found) return NextResponse.json(emptyPayload());

    const entries = found.records
        .map((r) => ({
            sessionId: r.session.id,
            date: r.session.date,
            takenAt: r.session.takenAt.toISOString(),
            time: dhakaTime(r.session.takenAt),
            kind: r.session.kind,
            subject: r.session.subject,
            status: r.status,
            note: r.note,
        }))
        .sort((a, b) => compareSessions(b, a));

    // Field Practical comes from the leave portal (outside our database), so
    // it is read after the transaction. Empty when the portal is off.
    const leavePortal = await isLeavePortalActive(courseId);
    let trips: Awaited<ReturnType<typeof fieldTrips>> = [];
    if (leavePortal) {
        const from = entries.length ? entries[entries.length - 1].date : today();
        trips = await fieldTrips(courseId, [found.studentId], from, today());
    }
    trips.sort((a, b) => b.exitAt.getTime() - a.exitAt.getTime());

    return NextResponse.json({
        tally: tally(found.records.map((r) => r.status)),
        entries,
        field: {
            ...fieldTotals(trips),
            list: trips.map((t) => ({
                date: t.date,
                exitTime: dhakaTime(t.exitAt),
                entryTime: t.entryAt ? dhakaTime(t.entryAt) : null,
                minutes: t.minutes,
                reason: t.reason,
            })),
        },
        leavePortal,
        threshold: LOW_ATTENDANCE_THRESHOLD,
    });
}
