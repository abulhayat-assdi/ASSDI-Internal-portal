/**
 * 1-hour-before reminder rules — pure, shared by the runner and its tests.
 *
 * A reminder is due for a timed (not all-day), still-scheduled program with
 * email on, that has not had its reminder yet, and starts within the next
 * hour. A program whose start has already passed never gets one (a server
 * that was down simply misses it), but one whose 60-minute mark was missed
 * still gets it as long as it has not started.
 */

export const REMINDER_LEAD_MS = 60 * 60 * 1000;

export interface ReminderCandidate {
    id: string;
    emailEnabled: boolean;
    status: string;
    allDay: boolean;
    reminderSentAt: Date | null;
    startAt: Date;
}

export function isReminderDue(event: ReminderCandidate, now: Date, leadMs: number = REMINDER_LEAD_MS): boolean {
    if (!event.emailEnabled || event.status !== "scheduled" || event.allDay || event.reminderSentAt) return false;
    const start = event.startAt.getTime();
    const t = now.getTime();
    return start > t && start <= t + leadMs;
}

export function selectDueReminders<T extends ReminderCandidate>(events: T[], now: Date, leadMs: number = REMINDER_LEAD_MS): T[] {
    return events.filter((e) => isReminderDue(e, now, leadMs)).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
}

/** Prisma `where` for the same rule (the selector re-checks the rows). */
export function dueReminderWhere(courseId: string, now: Date, leadMs: number = REMINDER_LEAD_MS) {
    return {
        courseId,
        emailEnabled: true,
        status: "scheduled",
        allDay: false,
        reminderSentAt: null,
        startAt: { gt: now, lte: new Date(now.getTime() + leadMs) },
    };
}

export function reminderDedupeKey(eventId: string, sequence: number): string {
    return `notice_reminder:${eventId}:${sequence}`;
}
