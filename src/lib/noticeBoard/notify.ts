import "server-only";

import { withCourseContext } from "@/lib/db";
import {
    buildCancelledMail,
    buildCreatedMail,
    buildMinutesMail,
    buildRescheduledMail,
    noticeDedupeKey,
} from "./emailContent";
import { eventUrl, icsAttachment, loadEvent, loadMailCourse, sendToRecipients, type LoadedEvent, type MailCourse } from "./mailing";

/**
 * Notice board emails. Called by the API routes AFTER their transaction
 * commits; each function loads what it needs itself, decides whether to send
 * (event.emailEnabled, course email_notifications feature, mail configured,
 * at least one recipient with an email) and never throws — failures are logged
 * and recorded in EmailLog. Run them through dispatchInBackground so the HTTP
 * response is not held up.
 *
 * Recipients are always the event's NoticeEventRecipient rows (never students).
 * Each recipient gets their own message (addresses are never shared). Mails
 * carry an .ics (METHOD:REQUEST, or CANCEL for cancellations, with
 * UID = <eventId>@notice-board and SEQUENCE = event.sequence) so calendar apps
 * update.
 */

export interface NotifyContext {
    courseId: string;
    eventId: string;
    actorName: string;
}

/** Loads course + event, or null when nothing should be sent. */
async function prepare(ctx: NotifyContext, label: string): Promise<{ course: MailCourse; loaded: LoadedEvent } | null> {
    const course = await loadMailCourse(ctx.courseId);
    if (!course) return null;
    const loaded = await loadEvent(ctx.courseId, ctx.eventId);
    if (!loaded) {
        console.warn(`[notice-board] ${label}: event ${ctx.eventId} not found`);
        return null;
    }
    if (!loaded.emailEnabled || !loaded.recipients.length) return null;
    return { course, loaded };
}

async function guarded(label: string, run: () => Promise<void>): Promise<void> {
    try {
        await run();
    } catch (error) {
        console.error(`[notice-board] ${label} failed:`, error instanceof Error ? error.message : error);
    }
}

/** New program created (or occurrences of a new series: called once with the first occurrence + count). */
export async function notifyEventCreated(ctx: NotifyContext & { occurrenceCount?: number }): Promise<void> {
    await guarded("created", async () => {
        const ready = await prepare(ctx, "created");
        if (!ready) return;
        const { course, loaded } = ready;
        const { event } = loaded;
        if (event.status === "cancelled") return;
        const mail = buildCreatedMail(event, {
            courseName: course.name,
            eventUrl: eventUrl(course, event.id),
            actorName: ctx.actorName,
            occurrenceCount: ctx.occurrenceCount,
        });
        const ics = icsAttachment(course, event, "REQUEST", ctx.actorName);
        await sendToRecipients({
            course,
            kind: "created",
            dedupeKey: noticeDedupeKey("created", event.id, event.sequence),
            recipients: loaded.recipients,
            ...mail,
            attachments: ics ? [ics] : undefined,
        });
    });
}

/** Date/time changed via Adjust. `previous` is the old range for the "আগের সময় → নতুন সময়" line. */
export async function notifyEventRescheduled(
    ctx: NotifyContext & { previous: { startAt: Date; endAt: Date | null; allDay: boolean } },
): Promise<void> {
    await guarded("rescheduled", async () => {
        const ready = await prepare(ctx, "rescheduled");
        if (!ready) return;
        const { course, loaded } = ready;
        const { event } = loaded;
        if (event.status === "cancelled") return;
        const mail = buildRescheduledMail(event, ctx.previous, {
            courseName: course.name,
            eventUrl: eventUrl(course, event.id),
            actorName: ctx.actorName,
        });
        const ics = icsAttachment(course, event, "REQUEST", ctx.actorName);
        await sendToRecipients({
            course,
            kind: "rescheduled",
            // sequence is bumped on every time change; the start stamp keeps a
            // change without a bump from being swallowed as a duplicate.
            dedupeKey: noticeDedupeKey("rescheduled", event.id, event.sequence, event.startAt.getTime()),
            recipients: loaded.recipients,
            ...mail,
            attachments: ics ? [ics] : undefined,
        });
    });
}

/** Meeting cancelled (reason is on the event). */
export async function notifyEventCancelled(ctx: NotifyContext): Promise<void> {
    await guarded("cancelled", async () => {
        const ready = await prepare(ctx, "cancelled");
        if (!ready) return;
        const { course, loaded } = ready;
        const { event } = loaded;
        const mail = buildCancelledMail(event, {
            courseName: course.name,
            eventUrl: eventUrl(course, event.id),
            actorName: ctx.actorName,
        });
        const ics = icsAttachment(course, event, "CANCEL", ctx.actorName);
        await sendToRecipients({
            course,
            kind: "cancelled",
            // cancelledAt differs after reopen + cancel again, so that re-send goes out.
            dedupeKey: noticeDedupeKey("cancelled", event.id, event.sequence, (loaded.cancelledAt ?? new Date()).getTime()),
            recipients: loaded.recipients,
            ...mail,
            attachments: ics ? [ics] : undefined,
        });
    });
}

/** Meeting minutes + action items (on Complete with sendEmail, or minutes re-sent). */
export async function notifyMeetingMinutes(ctx: NotifyContext): Promise<void> {
    await guarded("minutes", async () => {
        const ready = await prepare(ctx, "minutes");
        if (!ready) return;
        const { course, loaded } = ready;
        if (!loaded.minutes) return;
        const { event } = loaded;
        const mail = buildMinutesMail(event, loaded.minutes, {
            courseName: course.name,
            eventUrl: eventUrl(course, event.id),
            actorName: ctx.actorName,
        });
        const now = new Date();
        const result = await sendToRecipients({
            course,
            kind: "minutes",
            // Every explicit send / re-send is a new mail.
            dedupeKey: noticeDedupeKey("minutes", event.id, event.sequence, now.getTime()),
            recipients: loaded.recipients,
            ...mail,
        });
        if (result.sent > 0) {
            await withCourseContext({ courseId: ctx.courseId, isSuperAdmin: false }, (tx) =>
                tx.meetingMinutes.updateMany({ where: { eventId: event.id, courseId: ctx.courseId }, data: { emailedAt: now } }),
            );
        }
    });
}
