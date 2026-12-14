import "server-only";

import { withCourseContext as withCourseContextRaw, type CourseContext } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Background mail work queues for a DB connection (up to 10 s) instead of failing on a busy pool. */
const withCourseContext = <T,>(ctx: CourseContext, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCourseContextRaw(ctx, fn, { maxWait: 10_000 });
import { isFeatureEnabled } from "@/lib/features";
import { isMailConfigured, sendMail, type MailAttachment } from "@/lib/mailer";
import { EMAIL_NOTIFICATIONS_FEATURE } from "@/lib/notifications";
import { portalUrl } from "@/lib/emailAlerts/common";
import { buildIcs, buildIcsBundle } from "./ics";
import { htmlToText, NOTICE_MAIL_LOG_KIND, type MailEvent, type MailMinutes, type NoticeMailKind } from "./emailContent";

/**
 * Shared plumbing for notice board mails (notify.ts + reminders.ts): loads an
 * event with everything a mail shows, and sends one message per recipient
 * (staff addresses are never exposed to each other, and calendar apps only
 * accept an invite addressed to the person themselves), logging the send in
 * email_logs.
 */

export interface MailCourse {
    id: string;
    slug: string;
    name: string;
}

export interface LoadedEvent {
    event: MailEvent;
    emailEnabled: boolean;
    recipients: string[];
    /** Same recipients with their user ids (to mail only newly added ones). */
    recipientUsers: { userId: string; email: string }[];
    minutes: MailMinutes | null;
    hasMinutes: boolean;
    cancelledAt: Date | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmails(list: (string | null | undefined)[]): string[] {
    const out = list.map((e) => e?.trim().toLowerCase()).filter((e): e is string => Boolean(e) && EMAIL_RE.test(e!));
    return [...new Set(out)];
}

/** The course, or null when mail is not configured or the course's email_notifications feature is off. */
export async function loadMailCourse(courseId: string): Promise<MailCourse | null> {
    if (!isMailConfigured()) return null;
    const course = await withCourseContext({ courseId, isSuperAdmin: true }, (tx) =>
        tx.course.findUnique({ where: { id: courseId }, select: { id: true, slug: true, name: true, settings: true } }),
    );
    if (!course || !isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) return null;
    return { id: course.id, slug: course.slug, name: course.name };
}

export async function loadEvent(courseId: string, eventId: string): Promise<LoadedEvent | null> {
    const row = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.noticeEvent.findFirst({
            where: { id: eventId, courseId },
            include: {
                category: { select: { name: true, icon: true } },
                batches: { select: { batch: { select: { name: true } } } },
                assignees: { select: { user: { select: { displayName: true, deletedAt: true } } } },
                recipients: { select: { userId: true, user: { select: { email: true, deletedAt: true } } } },
                minutes: { select: { discussion: true, decisions: true, recordedByName: true } },
                actionItems: {
                    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
                    select: { task: true, dueDate: true, assignee: { select: { displayName: true } } },
                },
            },
        }),
    );
    if (!row) return null;

    const event: MailEvent = {
        id: row.id,
        title: row.title,
        description: row.description,
        startAt: row.startAt,
        endAt: row.endAt,
        allDay: row.allDay,
        location: row.location,
        onlineLink: row.onlineLink,
        priority: row.priority,
        status: row.status,
        cancelReason: row.cancelReason,
        sequence: row.sequence,
        categoryName: row.category.name,
        categoryIcon: row.category.icon,
        batchNames: row.batches.map((b) => b.batch.name),
        assigneeNames: row.assignees.filter((a) => !a.user.deletedAt).map((a) => a.user.displayName),
    };
    return {
        event,
        emailEnabled: row.emailEnabled,
        recipients: cleanEmails(row.recipients.filter((r) => !r.user.deletedAt).map((r) => r.user.email)),
        recipientUsers: row.recipients
            .filter((r) => !r.user.deletedAt && r.user.email)
            .map((r) => ({ userId: r.userId, email: r.user.email })),
        hasMinutes: Boolean(row.minutes),
        minutes: row.minutes
            ? {
                  discussion: row.minutes.discussion,
                  decisions: row.minutes.decisions,
                  recordedByName: row.minutes.recordedByName,
                  actionItems: row.actionItems.map((a) => ({
                      task: a.task,
                      assigneeName: a.assignee?.displayName ?? null,
                      dueDate: a.dueDate,
                  })),
              }
            : null,
        cancelledAt: row.cancelledAt,
    };
}

export function boardUrl(course: MailCourse): string {
    return portalUrl(course.slug, "/dashboard/notice-board");
}

export function eventUrl(course: MailCourse, eventId: string): string {
    return portalUrl(course.slug, `/dashboard/notice-board?event=${encodeURIComponent(eventId)}`);
}

/** .ics for an event (REQUEST for new/changed, CANCEL for cancelled). */
export function icsAttachment(
    course: MailCourse,
    event: MailEvent,
    method: "REQUEST" | "CANCEL",
    organizerName?: string,
    filename?: string,
): MailAttachment | null {
    try {
        const location = [event.location.trim(), event.onlineLink.trim()].filter(Boolean).join(" — ");
        const content = buildIcs({
            uid: `${event.id}@notice-board`,
            sequence: event.sequence,
            method,
            title: event.title,
            description: htmlToText(event.description),
            location,
            url: eventUrl(course, event.id),
            startAt: event.startAt,
            endAt: event.endAt,
            allDay: event.allDay,
            organizerName: organizerName || course.name,
        });
        return {
            filename: filename ?? (method === "CANCEL" ? "cancel.ics" : "invite.ics"),
            content,
            contentType: `text/calendar; charset=utf-8; method=${method}`,
        };
    } catch (error) {
        console.error("[notice-board] ics build failed:", error instanceof Error ? error.message : error);
        return null;
    }
}

export interface SendResult {
    status: "sent" | "partial" | "failed" | "duplicate" | "no-recipients";
    sent: number;
    failed: number;
}

/**
 * Mails each recipient separately and records one email_logs row under
 * `dedupeKey`. A key already logged as SENT is not sent again. Never throws.
 */
export async function sendToRecipients(opts: {
    course: MailCourse;
    kind: NoticeMailKind;
    dedupeKey: string;
    recipients: string[];
    subject: string;
    html: string;
    attachments?: MailAttachment[];
}): Promise<SendResult> {
    const { course, kind, dedupeKey, subject } = opts;
    const recipients = cleanEmails(opts.recipients);
    if (!recipients.length) return { status: "no-recipients", sent: 0, failed: 0 };
    const ctx = { courseId: course.id, isSuperAdmin: false };
    const logKind = NOTICE_MAIL_LOG_KIND[kind];

    try {
        const existing = await withCourseContext(ctx, (tx) =>
            tx.emailLog.findUnique({
                where: { courseId_dedupeKey: { courseId: course.id, dedupeKey } },
                select: { status: true, recipients: true },
            }),
        );
        if (existing?.status === "SENT") return { status: "duplicate", sent: 0, failed: 0 };
        // A retry after a partial failure mails only those who did not get it yet
        // (the log's `recipients` holds the addresses already delivered).
        const alreadyDelivered = new Set(existing?.recipients ?? []);
        const pending = recipients.filter((a) => !alreadyDelivered.has(a));
        if (!pending.length) return { status: "duplicate", sent: 0, failed: 0 };

        const delivered: string[] = [];
        const failed: string[] = [];
        let firstError: string | null = null;
        for (const address of pending) {
            try {
                const ok = await sendMail({
                    courseName: course.name,
                    to: [address],
                    subject,
                    html: opts.html,
                    attachments: opts.attachments,
                });
                if (ok) delivered.push(address);
                else {
                    failed.push(address);
                    firstError ??= "mail not configured";
                }
            } catch (e) {
                failed.push(address);
                firstError ??= e instanceof Error ? e.message : String(e);
            }
        }

        const status = failed.length === 0 ? "SENT" : "FAILED";
        const error = failed.length
            ? `${failed.length}/${pending.length} failed (${failed.join(", ")}): ${firstError ?? ""}`.slice(0, 1000)
            : null;
        // Only real deliveries go in `recipients`, so a later retry can skip them.
        const deliveredAll = [...new Set([...alreadyDelivered, ...delivered])];
        await withCourseContext(ctx, (tx) =>
            tx.emailLog.upsert({
                where: { courseId_dedupeKey: { courseId: course.id, dedupeKey } },
                update: { status, error, recipients: deliveredAll, subject, createdAt: new Date() },
                create: {
                    courseId: course.id,
                    kind: logKind,
                    dedupeKey,
                    recipients: deliveredAll,
                    subject,
                    status,
                    error,
                },
            }),
        ).catch((e) => console.error(`[notice-board] email log ${dedupeKey} failed:`, e instanceof Error ? e.message : e));

        if (failed.length) console.error(`[notice-board] ${logKind} ${dedupeKey}: ${error}`);
        return {
            status: failed.length === 0 ? "sent" : deliveredAll.length ? "partial" : "failed",
            sent: delivered.length,
            failed: failed.length,
        };
    } catch (e) {
        console.error(`[notice-board] ${logKind} ${dedupeKey} error:`, e instanceof Error ? e.message : e);
        return { status: "failed", sent: 0, failed: recipients.length };
    }
}

/**
 * Every upcoming session of the event's series (from this one on) in one
 * importable .ics, so a recurring meeting lands in the calendar in full — the
 * invite .ics itself only covers the first session. Null when not a series.
 */
export async function seriesBundleAttachment(course: MailCourse, eventId: string, organizerName?: string): Promise<MailAttachment | null> {
    try {
        const rows = await withCourseContext({ courseId: course.id, isSuperAdmin: false }, async (tx) => {
            const first = await tx.noticeEvent.findFirst({ where: { id: eventId, courseId: course.id }, select: { seriesId: true, startAt: true } });
            if (!first?.seriesId) return [];
            return tx.noticeEvent.findMany({
                where: { courseId: course.id, seriesId: first.seriesId, status: "scheduled", startAt: { gte: first.startAt } },
                orderBy: { startAt: "asc" },
                select: { id: true, title: true, description: true, location: true, onlineLink: true, startAt: true, endAt: true, allDay: true, sequence: true },
            });
        });
        if (rows.length < 2) return null;
        const content = buildIcsBundle(
            rows.map((r) => ({
                uid: `${r.id}@notice-board`,
                sequence: r.sequence,
                title: r.title,
                description: htmlToText(r.description),
                location: [r.location.trim(), r.onlineLink.trim()].filter(Boolean).join(" — "),
                url: eventUrl(course, r.id),
                startAt: r.startAt,
                endAt: r.endAt,
                allDay: r.allDay,
                organizerName: organizerName || course.name,
            })),
        );
        return { filename: "all-sessions.ics", content, contentType: "text/calendar; charset=utf-8; method=PUBLISH" };
    } catch (error) {
        console.error("[notice-board] series ics failed:", error instanceof Error ? error.message : error);
        return null;
    }
}
