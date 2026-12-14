import 'server-only';
import { withCourseContext } from '@/lib/db';
import { linkedStudents } from './accounts';
import { cached } from './cache';
import { selectIn } from './client';
import { dhakaDay, dhakaDayEnd, dhakaDayStart, dhakaDaysBetween, type LpLeaveRow, type LpScanRow } from './compute';

/**
 * "Who's on Leave" from the leave portal, in the same row shape as the old
 * /api/leave-status (plus a few extra fields). Only linked students of our
 * batches appear. Throws on leave-portal errors (the route reports them).
 */

export interface PortalLeaveStatusRow {
    id: string;
    studentName: string;
    studentRoll: string;
    studentPhone: string | null;
    studentBatchName: string;
    startDate: string;
    endDate: string;
    reason: string;
    totalLeaves: number;
    totalLeaveDays: number;
    /** extra (leave portal only) */
    source: 'leave_portal';
    startTime: string;
    endTime: string;
    official: boolean;
    status: string;
    /** last gate scan is an EXIT made on this leave */
    outside: boolean;
    /** outside and this leave's end time has passed (late return) */
    overdue: boolean;
}

const SHOWN_STATUSES = ['approved', 'completed'];

function dhakaTime(iso: string): string {
    return new Date(new Date(iso).getTime() + 6 * 3600_000).toISOString().slice(11, 16);
}

export async function leavePortalLeaveStatus(courseId: string, batchNames: string[], from: string, to: string): Promise<PortalLeaveStatusRow[]> {
    const students = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.batchStudent.findMany({
            where: { courseId, ...(batchNames.length ? { batchName: { in: batchNames } } : {}) },
            select: { id: true, name: true, roll: true, phone: true, batchName: true },
        }),
    );
    const linked = await linkedStudents(courseId, students.map((s) => s.id));
    if (linked.size === 0) return [];
    const byLp = new Map<string, (typeof students)[number]>();
    for (const s of students) {
        const lp = linked.get(s.id);
        if (lp) byLp.set(lp, s);
    }
    const lpIds = [...byLp.keys()].sort();

    const { leaves, history, lastScan } = await cached(`leavestatus:${courseId}:${from}:${to}:${lpIds.join(',')}`, async () => {
        const leaves = await selectIn<LpLeaveRow>('leave_requests', 'student_id', lpIds, [
            ['select', 'id,student_id,status,official,reason,start_at,end_at'],
            ['status', `in.(${SHOWN_STATUSES.join(',')})`],
            ['start_at', `lt.${dhakaDayEnd(to).toISOString()}`],
            ['end_at', `gte.${dhakaDayStart(from).toISOString()}`],
        ]);
        const onLeave = [...new Set(leaves.map((l) => l.student_id))];
        if (onLeave.length === 0) return { leaves, history: [] as LpLeaveRow[], lastScan: [] as LpScanRow[] };
        const [history, scans] = await Promise.all([
            selectIn<LpLeaveRow>('leave_requests', 'student_id', onLeave, [
                ['select', 'id,student_id,status,start_at,end_at'],
                ['status', `in.(${SHOWN_STATUSES.join(',')})`],
            ]),
            // only the newest scan per student matters; 7 days back is plenty for "outside now" (and keeps under PostgREST's 1000-row cap)
            selectIn<LpScanRow>('scan_logs', 'student_id', onLeave, [
                ['select', 'id,student_id,leave_id,action,scanned_at'],
                ['scanned_at', `gte.${new Date(Date.now() - 7 * 86400_000).toISOString()}`],
                ['order', 'scanned_at.desc,id.desc'],
            ]),
        ]);
        return { leaves, history, lastScan: scans };
    }, 30_000);

    // Newest scan per student; an EXIT means outside, on the leave it names.
    const lastExit = new Map<string, LpScanRow>();
    const seen = new Set<string>();
    for (const s of lastScan) {
        if (seen.has(s.student_id)) continue;
        seen.add(s.student_id);
        if (s.action === 'EXIT') lastExit.set(s.student_id, s);
    }
    const now = Date.now();
    const totals = new Map<string, { count: number; days: number }>();
    for (const h of history) {
        const t = totals.get(h.student_id) ?? { count: 0, days: 0 };
        t.count += 1;
        t.days += dhakaDaysBetween(new Date(h.start_at), new Date(h.end_at)).length;
        totals.set(h.student_id, t);
    }

    const rows: PortalLeaveStatusRow[] = [];
    for (const l of leaves) {
        const s = byLp.get(l.student_id);
        if (!s) continue;
        const t = totals.get(l.student_id);
        const exit = lastExit.get(l.student_id);
        // A student with two leaves is outside on the one the exit was made for.
        const outside = Boolean(exit && (!exit.leave_id || exit.leave_id === l.id));
        rows.push({
            id: l.id,
            studentName: s.name,
            studentRoll: s.roll,
            studentPhone: s.phone || null,
            studentBatchName: s.batchName,
            startDate: dhakaDay(new Date(l.start_at)),
            endDate: dhakaDay(new Date(l.end_at)),
            reason: l.reason ?? '',
            totalLeaves: t?.count ?? 1,
            totalLeaveDays: t?.days ?? 1,
            source: 'leave_portal',
            startTime: dhakaTime(l.start_at),
            endTime: dhakaTime(l.end_at),
            official: Boolean(l.official),
            status: l.status,
            outside,
            overdue: outside && new Date(l.end_at).getTime() < now,
        });
    }
    rows.sort(
        (a, b) =>
            a.studentBatchName.localeCompare(b.studentBatchName, undefined, { numeric: true, sensitivity: 'base' }) ||
            a.studentRoll.localeCompare(b.studentRoll, undefined, { numeric: true, sensitivity: 'base' }) ||
            a.startDate.localeCompare(b.startDate),
    );
    return rows;
}
