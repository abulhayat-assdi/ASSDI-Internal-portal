import "server-only";

import { withCourseContext as withCourseContextRaw, type CourseContext } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Background mail work queues for a DB connection (up to 10 s) instead of failing on a busy pool. */
const withCourseContext = <T,>(ctx: CourseContext, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCourseContextRaw(ctx, fn, { maxWait: 10_000 });
import { isFeatureEnabled } from "@/lib/features";
import { isMailConfigured } from "@/lib/mailer";
import { EMAIL_NOTIFICATIONS_FEATURE } from "@/lib/notifications";
import { buildReminderMail } from "./emailContent";
import { eventUrl, loadEvent, sendToRecipients, type MailCourse } from "./mailing";
import { dueReminderWhere, reminderDedupeKey, selectDueReminders } from "./reminderRules";

export interface NoticeReminderResult {
    course: string;
    due: number;
    sent: number;
    failed: number;
}

/**
 * Every ~10 minutes (instrumentation.ts → /api/cron/notice-board-reminders):
 * emails "starts in 1 hour" reminders for timed programs, across every active
 * course with email notifications on. See reminderRules.ts for who is due.
 *
 * reminderSentAt is set once the reminder went out (or there was nobody to
 * send it to). If every send failed it stays null, so the next run retries —
 * but never after the program has started.
 */
export async function runNoticeBoardReminders(now: Date = new Date()): Promise<NoticeReminderResult[]> {
    if (!isMailConfigured()) return [];

    const courses = await withCourseContext({ courseId: null, isSuperAdmin: true }, (tx) =>
        tx.course.findMany({
            where: { status: { in: ["ACTIVE", "TRIAL"] } },
            select: { id: true, slug: true, name: true, settings: true },
        }),
    );

    const results: NoticeReminderResult[] = [];
    for (const course of courses) {
        if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) continue;
        try {
            const result = await runForCourse({ id: course.id, slug: course.slug, name: course.name }, now);
            if (result.due) results.push(result);
        } catch (error) {
            console.error(`[notice-reminders] ${course.slug} failed:`, error instanceof Error ? error.message : error);
        }
    }
    return results;
}

async function runForCourse(course: MailCourse, now: Date): Promise<NoticeReminderResult> {
    const ctx = { courseId: course.id, isSuperAdmin: false };
    const rows = await withCourseContext(ctx, (tx) =>
        tx.noticeEvent.findMany({
            where: dueReminderWhere(course.id, now),
            select: { id: true, emailEnabled: true, status: true, allDay: true, reminderSentAt: true, startAt: true, sequence: true },
            orderBy: { startAt: "asc" },
        }),
    );
    const due = selectDueReminders(rows, now);
    const result: NoticeReminderResult = { course: course.slug, due: due.length, sent: 0, failed: 0 };

    for (const row of due) {
        try {
            const loaded = await loadEvent(course.id, row.id);
            if (!loaded) continue;
            const { event } = loaded;
            // The event may have been adjusted since the query; only remind for this version.
            if (event.sequence !== row.sequence || event.status !== "scheduled") continue;

            const mail = buildReminderMail(event, { courseName: course.name, eventUrl: eventUrl(course, event.id) });
            const send = await sendToRecipients({
                course,
                kind: "reminder",
                dedupeKey: reminderDedupeKey(event.id, event.sequence),
                recipients: loaded.recipients,
                ...mail,
            });
            result.sent += send.sent;
            result.failed += send.failed;
            // Retry on the next run (until the start) — a partial send retries only the
            // addresses that failed, since the log remembers who already got it.
            if (send.status === "failed" || send.status === "partial") continue;

            await withCourseContext(ctx, (tx) =>
                tx.noticeEvent.updateMany({
                    where: { id: event.id, courseId: course.id, sequence: event.sequence, reminderSentAt: null },
                    data: { reminderSentAt: new Date() },
                }),
            );
        } catch (error) {
            console.error(`[notice-reminders] ${course.slug}/${row.id} failed:`, error instanceof Error ? error.message : error);
        }
    }
    return result;
}
