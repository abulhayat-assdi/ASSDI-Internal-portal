import 'server-only';
import { leavePortalActive, linkedStudents } from './accounts';
import { cached } from './cache';
import { select, selectIn } from './client';
import { dhakaDayEnd, dhakaDayStart, pairScans, type LpScanRow } from './compute';

export interface LeaveHistoryItem {
    id: string;
    /** leave-portal status: pending_teacher | pending_admin | approved | rejected | need_clarification | completed | cancelled | expired */
    status: string;
    reason: string;
    /** Official (bulk) leave = field work */
    official: boolean;
    startAt: Date;
    endAt: Date;
    /** EXIT → ENTRY pairs on this leave; entryAt null = still outside */
    exits: { exitAt: Date; entryAt: Date | null }[];
    /** Minutes late on return (from late_entries), null when never late */
    lateMinutes: number | null;
}

interface LeaveRow {
    id: string;
    status: string;
    reason: string | null;
    official: boolean | null;
    start_at: string;
    end_at: string;
}

interface LateRow {
    leave_id: string;
    expected_return_at: string;
    attempted_at: string;
    final_entry_scan_id: number | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One student's leave-portal leave requests overlapping the Dhaka dates
 * [from, to] (inclusive), newest first, with their gate exits/entries and late
 * minutes. Never throws: [] when not configured, feature off, unlinked or the
 * leave portal is unreachable.
 */
export async function studentLeaveHistory(courseId: string, batchStudentId: string, from: string, to: string): Promise<LeaveHistoryItem[]> {
    try {
        if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from > to) return [];
        if (!(await leavePortalActive(courseId))) return [];
        const lpUserId = (await linkedStudents(courseId, [batchStudentId])).get(batchStudentId);
        if (!lpUserId) return [];
        return await cached(`history:${lpUserId}:${from}:${to}`, () => loadHistory(lpUserId, from, to));
    } catch (err) {
        console.error('[leave-portal] studentLeaveHistory failed:', err instanceof Error ? err.message : 'unknown');
        return [];
    }
}

async function loadHistory(lpUserId: string, from: string, to: string): Promise<LeaveHistoryItem[]> {
    const leaves = await select<LeaveRow>('leave_requests', [
        ['select', 'id,status,reason,official,start_at,end_at'],
        ['student_id', `eq.${lpUserId}`],
        ['start_at', `lt.${dhakaDayEnd(to).toISOString()}`],
        ['end_at', `gte.${dhakaDayStart(from).toISOString()}`],
        ['order', 'start_at.desc'],
        ['limit', '500'],
    ]);
    if (leaves.length === 0) return [];
    const ids = leaves.map((l) => l.id);
    const [scans, lates] = await Promise.all([
        selectIn<LpScanRow>('scan_logs', 'leave_id', ids, [
            ['select', 'id,student_id,leave_id,action,scanned_at'],
            ['student_id', `eq.${lpUserId}`],
            ['order', 'scanned_at.asc,id.asc'],
        ]),
        selectIn<LateRow>('late_entries', 'leave_id', ids, [['select', 'leave_id,expected_return_at,attempted_at,final_entry_scan_id']]).catch(() => [] as LateRow[]),
    ]);
    const scanTime = new Map(scans.map((s) => [String(s.id), new Date(s.scanned_at).getTime()]));
    const pairsByLeave = new Map<string, { exitAt: Date; entryAt: Date | null }[]>();
    for (const p of pairScans(scans)) {
        if (!p.leaveId) continue;
        const list = pairsByLeave.get(p.leaveId) ?? [];
        list.push({ exitAt: p.exitAt, entryAt: p.entryAt });
        pairsByLeave.set(p.leaveId, list);
    }
    const lateByLeave = new Map<string, number>();
    for (const l of lates) {
        const expected = new Date(l.expected_return_at).getTime();
        const back = (l.final_entry_scan_id != null && scanTime.get(String(l.final_entry_scan_id))) || new Date(l.attempted_at).getTime();
        const mins = Math.max(0, Math.ceil((back - expected) / 60000));
        lateByLeave.set(l.leave_id, Math.max(lateByLeave.get(l.leave_id) ?? 0, mins));
    }
    return leaves.map((l) => ({
        id: l.id,
        status: l.status,
        reason: l.reason ?? '',
        official: Boolean(l.official),
        startAt: new Date(l.start_at),
        endAt: new Date(l.end_at),
        exits: pairsByLeave.get(l.id) ?? [],
        lateMinutes: lateByLeave.has(l.id) ? lateByLeave.get(l.id)! : null,
    }));
}
