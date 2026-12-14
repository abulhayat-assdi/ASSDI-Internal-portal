// Real implementations behind ./feed.ts (the read contract other workstreams import).
// Keep the exported names and signatures. Callers wrap these in .catch, but each
// one also returns an empty result itself when the portal is off/unconfigured.
import 'server-only';
import type { FieldTrip, LeavePortalPresence } from './feed';
import { invert, leavePortalActive, linkedStudents, linkedStudentsOfBatch } from './accounts';
import { cached } from './cache';
import { selectIn } from './client';
import {
    GRANTED_STATUSES,
    computeFieldTrips,
    computeLeaveDays,
    computePresence,
    dhakaDayEnd,
    dhakaDayStart,
    type LpLeaveRow,
    type LpScanRow,
} from './compute';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LEAVE_COLUMNS = 'id,student_id,status,official,reason,start_at,end_at';
const SCAN_COLUMNS = 'id,student_id,leave_id,action,scanned_at';
const EXIT_EARLY_MARGIN_MS = 3 * 60 * 60 * 1000;

export async function isLeavePortalActiveImpl(courseId: string): Promise<boolean> {
    return leavePortalActive(courseId);
}

/**
 * Students of the batch away at `at`: a granted leave covers `at` and their
 * last gate scan (≤ at) is an EXIT. Official → FIELD, else EXCUSED.
 * Approved-but-not-yet-exited students are NOT included (they are still on
 * campus) — see computePresence.
 */
const OVERDUE_LOOKBACK_MS = 3 * 86400_000;

export async function presenceAtImpl(courseId: string, batchId: string, at: Date): Promise<Map<string, LeavePortalPresence>> {
    if (!(await leavePortalActive(courseId))) return new Map();
    const linked = await linkedStudentsOfBatch(courseId, batchId);
    if (linked.size === 0) return new Map();
    const minute = Math.floor(at.getTime() / 60000);
    const lpIds = [...linked.values()].sort();
    const byLp = await cached(`presence:${courseId}:${batchId}:${minute}:${lpIds.length}`, async () => {
        const iso = at.toISOString();
        const leaves = await selectIn<LpLeaveRow>('leave_requests', 'student_id', lpIds, [
            ['select', LEAVE_COLUMNS],
            ['status', `in.(${GRANTED_STATUSES.join(',')})`],
            ['start_at', `lte.${iso}`],
            // Leaves that ended up to 3 days ago too: someone still outside after their leave is LATE.
            ['end_at', `gte.${new Date(at.getTime() - OVERDUE_LOOKBACK_MS).toISOString()}`],
        ]);
        if (leaves.length === 0) return new Map<string, LeavePortalPresence>();
        // An EXIT is only possible inside a leave window (or up to `exit_early_minutes`, default 15, before
        // it — 0023_phaseA_gate_status.sql), so the deciding scan is never long before the earliest covering start.
        const since = new Date(Math.min(...leaves.map((l) => new Date(l.start_at).getTime())) - EXIT_EARLY_MARGIN_MS).toISOString();
        const scans = await selectIn<LpScanRow>('scan_logs', 'student_id', [...new Set(leaves.map((l) => l.student_id))], [
            ['select', SCAN_COLUMNS],
            ['scanned_at', `gte.${since}`],
            ['scanned_at', `lte.${iso}`],
            ['order', 'scanned_at.asc,id.asc'],
        ]);
        return computePresence(leaves, scans, at);
    }, 30_000);
    const toLocal = invert(linked);
    const out = new Map<string, LeavePortalPresence>();
    for (const [lpId, p] of byLp) {
        const local = toLocal.get(lpId);
        if (local) out.set(local, p);
    }
    return out;
}

/** Leaves of the given students overlapping [from, to] plus the scans on those leaves. */
export async function leavesAndScans(lpIds: string[], from: string, to: string, official: boolean | null) {
    const params: Array<[string, string]> = [
        ['select', LEAVE_COLUMNS],
        ['start_at', `lt.${dhakaDayEnd(to).toISOString()}`],
        ['end_at', `gte.${dhakaDayStart(from).toISOString()}`],
    ];
    if (official !== null) params.push(['official', `is.${official}`]);
    const leaves = await selectIn<LpLeaveRow>('leave_requests', 'student_id', lpIds, params);
    if (leaves.length === 0) return { leaves, scans: [] as LpScanRow[] };
    const scans = await selectIn<LpScanRow>('scan_logs', 'leave_id', leaves.map((l) => l.id), [
        ['select', SCAN_COLUMNS],
        ['order', 'scanned_at.asc,id.asc'],
    ]);
    return { leaves, scans };
}

function validRange(from: string, to: string): boolean {
    return ISO_DATE.test(from) && ISO_DATE.test(to) && from <= to;
}

/** Dhaka days each student was actually outside on a personal (non-official) leave. */
export async function leaveDaysImpl(courseId: string, ids: string[], from: string, to: string): Promise<Map<string, Set<string>>> {
    if (!validRange(from, to) || ids.length === 0) return new Map();
    if (!(await leavePortalActive(courseId))) return new Map();
    const linked = await linkedStudents(courseId, ids);
    if (linked.size === 0) return new Map();
    const lpIds = [...linked.values()].sort();
    const byLp = await cached(`leavedays:${courseId}:${from}:${to}:${lpIds.join(',')}`, async () => {
        const { leaves, scans } = await leavesAndScans(lpIds, from, to, false);
        return computeLeaveDays(leaves, scans, from, to);
    });
    const toLocal = invert(linked);
    const out = new Map<string, Set<string>>();
    for (const [lpId, days] of byLp) {
        const local = toLocal.get(lpId);
        if (local) out.set(local, new Set(days));
    }
    return out;
}

/** Official-leave (field work) EXIT → ENTRY trips whose exit is on a Dhaka day in [from, to]. */
export async function fieldTripsImpl(courseId: string, ids: string[], from: string, to: string): Promise<FieldTrip[]> {
    if (!validRange(from, to) || ids.length === 0) return [];
    if (!(await leavePortalActive(courseId))) return [];
    const linked = await linkedStudents(courseId, ids);
    if (linked.size === 0) return [];
    const lpIds = [...linked.values()].sort();
    const trips = await cached(`fieldtrips:${courseId}:${from}:${to}:${lpIds.join(',')}`, async () => {
        const { leaves, scans } = await leavesAndScans(lpIds, from, to, true);
        return computeFieldTrips(leaves, scans, from, to);
    });
    const toLocal = invert(linked);
    const out: FieldTrip[] = [];
    for (const t of trips) {
        const local = toLocal.get(t.studentId);
        if (!local) continue;
        out.push({ batchStudentId: local, date: t.date, exitAt: t.exitAt, entryAt: t.entryAt, minutes: t.minutes, reason: t.reason });
    }
    return out;
}
