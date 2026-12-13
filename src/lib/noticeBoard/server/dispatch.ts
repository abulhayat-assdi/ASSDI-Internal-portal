import "server-only";
import {
    notifyEventCancelled, notifyEventCreated, notifyEventRescheduled, notifyMeetingMinutes,
} from "../notify";
import type { TimeRange } from "../time";

/**
 * Post-commit email side effects. Call ONLY after the DB transaction has
 * committed. The notify functions never throw and decide themselves whether to
 * send; the response is never held up.
 */
export type PendingNotice =
    | { kind: "created"; eventId: string; occurrenceCount?: number }
    | { kind: "rescheduled"; eventId: string; previous: TimeRange }
    | { kind: "cancelled"; eventId: string }
    | { kind: "minutes"; eventId: string };

/** Same UID scheme the notice board emails use (src/lib/noticeBoard/mailing.ts). */
export function icsUid(eventId: string): string {
    return `${eventId}@notice-board`;
}

export function fireNotices(courseId: string, actorName: string, notices: PendingNotice[]): void {
    for (const n of notices) {
        const ctx = { courseId, eventId: n.eventId, actorName };
        const run = (): Promise<void> => {
            switch (n.kind) {
                case "created":
                    return notifyEventCreated({ ...ctx, occurrenceCount: n.occurrenceCount });
                case "rescheduled":
                    return notifyEventRescheduled({ ...ctx, previous: n.previous });
                case "cancelled":
                    return notifyEventCancelled(ctx);
                case "minutes":
                    return notifyMeetingMinutes(ctx);
            }
        };
        void run().catch((error) => {
            console.error(`[notice-board] notify ${n.kind} failed:`, error instanceof Error ? error.message : error);
        });
    }
}
