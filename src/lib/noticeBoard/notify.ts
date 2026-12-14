import "server-only";

import { withCourseContext as withCourseContextRaw, type CourseContext } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Background mail work queues for a DB connection (up to 10 s) instead of failing on a busy pool. */
const withCourseContext = <T,>(ctx: CourseContext, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCourseContextRaw(ctx, fn, { maxWait: 10_000 });
import {
    buildCancelledMail,
    buildCreatedMail,
    buildDeletedMail,
    buildMinutesMail,
    buildRescheduledMail,
    buildTimelineSummaryMail,
    noticeDedupeKey,
} from "./emailContent";
import { boardUrl, eventUrl, seriesBundleAttachment, icsAttachment, loadEvent, loadMailCourse, sendToRecipients, type LoadedEvent, type MailCourse } from "./mailing";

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

/**
 * New program created (or occurrences of a new series: called once with the
 * first occurrence + count). `onlyUserIds`: mail just these recipients (people
 * added to a program whose email was already on). `resend`: email was switched
 * off and on again — a new mail, not a duplicate of the first one.
 */
export async function notifyEventCreated(
    ctx: NotifyContext & { occurrenceCount?: number; onlyUserIds?: string[]; resend?: boolean },
): Promise<void> {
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
        const bundle = ctx.occurrenceCount && ctx.occurrenceCount > 1 ? await seriesBundleAttachment(course, event.id, ctx.actorName) : null;
        const attachments = [ics, bundle].filter((a): a is NonNullable<typeof a> => Boolean(a));
        await sendToRecipients({
            course,
            kind: "created",
            dedupeKey:
                ctx.onlyUserIds || ctx.resend
                    ? noticeDedupeKey("created", event.id, event.sequence, Date.now())
                    : noticeDedupeKey("created", event.id, event.sequence),
            recipients: ctx.onlyUserIds
                ? loaded.recipientUsers.filter((r) => ctx.onlyUserIds!.includes(r.userId)).map((r) => r.email)
                : loaded.recipients,
            ...mail,
            attachments: attachments.length ? attachments : undefined,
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

/**
 * A batch timeline applied from a template: ONE summary mail per recipient
 * listing every program created (instead of one "created" mail each), with an
 * .ics per program. All programs of one apply share the same recipients.
 */
export async function notifyTimelineCreated(ctx: {
    courseId: string;
    eventIds: string[];
    actorName: string;
    templateName?: string;
}): Promise<void> {
    await guarded("timeline", async () => {
        if (!ctx.eventIds.length) return;
        const course = await loadMailCourse(ctx.courseId);
        if (!course) return;
        // One at a time: each load is its own transaction, and a parallel burst
        // can exhaust the connection pool (P2028).
        const loaded: LoadedEvent[] = [];
        for (const id of ctx.eventIds) {
            const l = await loadEvent(ctx.courseId, id);
            if (l && l.emailEnabled && l.event.status !== "cancelled") loaded.push(l);
        }
        if (!loaded.length) return;
        const recipients = [...new Set(loaded.flatMap((l) => l.recipients))];
        if (!recipients.length) return;
        const events = loaded.map((l) => l.event).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
        const mail = buildTimelineSummaryMail(events, {
            courseName: course.name,
            eventUrl: boardUrl(course),
            actorName: ctx.actorName,
            templateName: ctx.templateName,
        });
        const attachments = events
            .map((e, i) => icsAttachment(course, e, "REQUEST", ctx.actorName, `program-${i + 1}.ics`))
            .filter((a): a is NonNullable<typeof a> => Boolean(a));
        await sendToRecipients({
            course,
            kind: "timeline",
            // Same set of programs → same key, so a double call never mails twice.
            dedupeKey: noticeDedupeKey("timeline", events[0].id, 0, events.length),
            recipients,
            ...mail,
            attachments: attachments.length ? attachments : undefined,
        });
    });
}

/**
 * Programs deleted while still upcoming. `snapshots` are loaded BEFORE the
 * delete (loadEvent cannot see them afterwards). Each recipient gets one mail
 * listing the programs they were on, with a CANCEL .ics per program so the
 * calendar entries go away too.
 */
export async function notifyEventsDeleted(ctx: { courseId: string; actorName: string; snapshots: LoadedEvent[] }): Promise<void> {
    await guarded("deleted", async () => {
        const live = ctx.snapshots.filter((s) => s.emailEnabled && s.event.status === "scheduled" && s.recipients.length);
        if (!live.length) return;
        const course = await loadMailCourse(ctx.courseId);
        if (!course) return;
        // Group recipients by the exact set of programs they were on (normally one group).
        const groups = new Map<string, { events: LoadedEvent[]; emails: string[] }>();
        const byEmail = new Map<string, LoadedEvent[]>();
        for (const s of live) for (const email of s.recipients) byEmail.set(email, [...(byEmail.get(email) ?? []), s]);
        for (const [email, list] of byEmail) {
            const key = list.map((l) => l.event.id).sort().join(",");
            const g = groups.get(key) ?? { events: list, emails: [] };
            g.emails.push(email);
            groups.set(key, g);
        }
        for (const g of groups.values()) {
            const events = g.events.map((l) => l.event).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
            const mail = buildDeletedMail(events, { courseName: course.name, eventUrl: boardUrl(course), actorName: ctx.actorName });
            const attachments = events
                .map((e, i) => icsAttachment(course, { ...e, sequence: e.sequence + 1 }, "CANCEL", ctx.actorName, events.length > 1 ? `cancel-${i + 1}.ics` : "cancel.ics"))
                .filter((a): a is NonNullable<typeof a> => Boolean(a));
            await sendToRecipients({
                course,
                kind: "deleted",
                dedupeKey: noticeDedupeKey("deleted", events[0].id, events[0].sequence, events.length),
                recipients: g.emails,
                ...mail,
                attachments: attachments.length ? attachments : undefined,
            });
        }
    });
}
