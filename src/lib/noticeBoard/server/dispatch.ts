import "server-only";
import {
    notifyEventCancelled, notifyEventCreated, notifyEventRescheduled, notifyMeetingMinutes, notifyTimelineCreated,
} from "../notify";
import type { TimeRange } from "../time";

/**
 * Post-commit email side effects. Call ONLY after the DB transaction has
 * committed. The notify functions never throw and decide themselves whether to
 * send; the response is never held up.
 */
export type PendingNotice =
    | { kind: "created"; eventId: string; occurrenceCount?: number; onlyUserIds?: string[]; resend?: boolean }
    | { kind: "rescheduled"; eventId: string; previous: TimeRange }
    | { kind: "cancelled"; eventId: string }
    | { kind: "minutes"; eventId: string }
    /** Template apply: one summary mail for all created programs. */
    | { kind: "timeline"; eventIds: string[]; templateName?: string };

/** Same UID scheme the notice board emails use (src/lib/noticeBoard/mailing.ts). */
export function icsUid(eventId: string): string {
    return `${eventId}@notice-board`;
}

export function fireNotices(courseId: string, actorName: string, notices: PendingNotice[]): void {
    if (!notices.length) return;
    const runOne = (n: PendingNotice): Promise<void> => {
        if (n.kind === "timeline") {
            return notifyTimelineCreated({ courseId, eventIds: n.eventIds, actorName, templateName: n.templateName });
        }
        const ctx = { courseId, eventId: n.eventId, actorName };
        switch (n.kind) {
            case "created":
                return notifyEventCreated({ ...ctx, occurrenceCount: n.occurrenceCount, onlyUserIds: n.onlyUserIds, resend: n.resend });
            case "rescheduled":
                return notifyEventRescheduled({ ...ctx, previous: n.previous });
            case "cancelled":
                return notifyEventCancelled(ctx);
            case "minutes":
                return notifyMeetingMinutes(ctx);
        }
    };
    // Sequential, in the background: a "following" series edit can queue dozens
    // of mails, and firing them all at once would exhaust the DB pool.
    void (async () => {
        for (const n of notices) {
            try {
                await runOne(n);
            } catch (error) {
                console.error(`[notice-board] notify ${n.kind} failed:`, error instanceof Error ? error.message : error);
            }
        }
    })();
}
