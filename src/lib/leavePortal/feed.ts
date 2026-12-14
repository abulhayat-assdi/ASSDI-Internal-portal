/**
 * Read side of the leave portal (Gate-Access-Portal, a separate Supabase
 * project) for the rest of this app: who is on leave / on field work, and
 * field trips with their exit/entry times.
 *
 * CONTRACT — attendance, reports and email alerts import ONLY these functions.
 * Every function returns an empty result (never throws) when the leave portal
 * is not configured, not enabled for the course, or unreachable, so callers
 * work unchanged without it. Students are identified by batch_students.id.
 */

export type LeavePortalPresence = 'EXCUSED' | 'FIELD' | 'LATE';

export interface FieldTrip {
    batchStudentId: string;
    /** "YYYY-MM-DD" Dhaka day of the exit */
    date: string;
    exitAt: Date;
    /** null = still outside */
    entryAt: Date | null;
    /** exit → entry (or → now when still outside), whole minutes */
    minutes: number;
    reason: string;
}

/** True when env is configured AND the course has the `leave_portal` feature on. */
export async function isLeavePortalActive(courseId: string): Promise<boolean> {
    const { isLeavePortalActiveImpl } = await import('./server');
    return isLeavePortalActiveImpl(courseId).catch(() => false);
}

/**
 * Roll-call pre-fill: students of the batch who are away at `at` because of a
 * leave-portal leave. Official (bulk) leave → FIELD, personal leave → EXCUSED,
 * still outside after the leave ended (overdue) → LATE.
 */
export async function presenceAt(courseId: string, batchId: string, at: Date): Promise<Map<string, LeavePortalPresence>> {
    const { presenceAtImpl } = await import('./server');
    return presenceAtImpl(courseId, batchId, at).catch(() => new Map());
}

/**
 * Days ("YYYY-MM-DD", Dhaka) each student had an approved personal leave
 * covering part of the day. Used to skip leave days in late/absent streaks.
 */
export async function leaveDays(courseId: string, batchStudentIds: string[], from: string, to: string): Promise<Map<string, Set<string>>> {
    const { leaveDaysImpl } = await import('./server');
    return leaveDaysImpl(courseId, batchStudentIds, from, to).catch(() => new Map());
}

/**
 * Same as leaveDays, but throws when the leave portal cannot be read, for
 * callers that must not act on missing data (streak emails would otherwise
 * count days of approved leave as absences).
 */
export async function leaveDaysOrThrow(courseId: string, batchStudentIds: string[], from: string, to: string): Promise<Map<string, Set<string>>> {
    const { leaveDaysImpl } = await import('./server');
    return leaveDaysImpl(courseId, batchStudentIds, from, to);
}

/** Field trips (Official leave exits) between two Dhaka dates, inclusive. */
export async function fieldTrips(courseId: string, batchStudentIds: string[], from: string, to: string): Promise<FieldTrip[]> {
    const { fieldTripsImpl } = await import('./server');
    return fieldTripsImpl(courseId, batchStudentIds, from, to).catch(() => []);
}
