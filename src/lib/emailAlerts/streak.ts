import type { AttendanceStatus } from '@prisma/client';

/**
 * Late / absent streaks, counted in SESSIONS (a batch can have several Class
 * and Practice sessions a day). Pure, so the email sweep, the weekly digest
 * and the admin's student page all count the same way.
 *
 * Skipped — neither counted nor breaking the streak:
 *  - EXCUSED (On Leave) and FIELD (out on field work) sessions,
 *  - sessions on a day the student had approved leave (`onLeave`),
 *  - sessions the student has no record for (status null).
 */

export interface StreakSession {
    /** Session id: the streak's oldest session keys its dedupe. */
    id: string;
    date: string;
    status: AttendanceStatus | null;
    onLeave?: boolean;
}

export interface StreakResult {
    type: 'LATE' | 'ABSENT';
    /** Number of sessions in the streak. */
    count: number;
    /** Id of the first (oldest) session of the streak. Stable while the streak grows. */
    startSessionId: string;
    /** Date of the first (oldest) session of the streak. */
    startDate: string;
    /** Date of the most recent session of the streak. */
    endDate: string;
    /** One date per session, oldest first (a date repeats when several sessions of a day count). */
    dates: string[];
}

function skipped(s: StreakSession): boolean {
    return s.status === null || s.status === 'EXCUSED' || s.status === 'FIELD' || Boolean(s.onLeave);
}

/**
 * The student's current streak, walking back from the batch's latest session.
 * `sessions` is newest first (by date, then by the time the roll call was taken).
 */
export function currentStreak(sessions: StreakSession[]): StreakResult | null {
    let type: 'LATE' | 'ABSENT' | null = null;
    const hits: StreakSession[] = [];
    for (const s of sessions) {
        if (skipped(s)) continue;
        if (s.status !== 'LATE' && s.status !== 'ABSENT') break;
        if (type === null) type = s.status;
        else if (s.status !== type) break;
        hits.push(s);
    }
    if (!type || !hits.length) return null;
    const oldest = hits[hits.length - 1];
    return {
        type,
        count: hits.length,
        startSessionId: oldest.id,
        startDate: oldest.date,
        endDate: hits[0].date,
        dates: hits.map((h) => h.date).reverse(),
    };
}

/** The longest LATE and ABSENT runs over the whole history. `sessions` is oldest first. */
export function longestStreaks(sessions: StreakSession[]): { LATE: number; ABSENT: number } {
    const best = { LATE: 0, ABSENT: 0 };
    let type: 'LATE' | 'ABSENT' | null = null;
    let run = 0;
    for (const s of sessions) {
        if (skipped(s)) continue;
        if (s.status === 'LATE' || s.status === 'ABSENT') {
            run = s.status === type ? run + 1 : 1;
            type = s.status;
            if (run > best[type]) best[type] = run;
        } else {
            type = null;
            run = 0;
        }
    }
    return best;
}

/** "2026-11-10, 2026-11-11 (২টি সেশন)" — each date once, with its session count when more than one. */
export function streakDatesText(dates: string[]): string {
    const counts = new Map<string, number>();
    for (const d of dates) counts.set(d, (counts.get(d) ?? 0) + 1);
    return [...counts.entries()].map(([d, n]) => (n > 1 ? `${d} (${n}টি সেশন)` : d)).join(', ');
}
