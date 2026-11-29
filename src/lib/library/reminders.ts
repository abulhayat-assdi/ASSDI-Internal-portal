import "server-only";

import { withCourseContext } from "@/lib/db";
import { isFeatureEnabled } from "@/lib/features";
import { isMailConfigured } from "@/lib/mailer";
import { sendLibraryMailToStudent, type DispatchResult } from "@/lib/notifications";
import { addDays, daysBetween, todayInDhaka } from "./rules";
import { LIBRARY_FEATURE } from "./server";

export interface LibraryReminderResult {
    course: string;
    dueTomorrow: number;
    overdue: number;
    sent: number;
}

/**
 * Daily (07:00 Asia/Dhaka) sweep over every course with the library on:
 *  - a reminder the day before a borrowed book is due (once per due date),
 *  - an overdue alert every day the book is late (once per day).
 * A reminder is recorded only once it was actually mailed, so a mail outage
 * means it is tried again on the next run rather than silently dropped.
 * Overdue loans are also flagged on the student's and staff pages regardless.
 */
export async function runLibraryReminders(now: Date = new Date()): Promise<LibraryReminderResult[]> {
    if (!isMailConfigured()) return [];
    const today = todayInDhaka(now);
    const tomorrow = addDays(today, 1);

    const courses = await withCourseContext({ courseId: null, isSuperAdmin: true }, (tx) =>
        tx.course.findMany({
            where: { status: { in: ["ACTIVE", "TRIAL"] } },
            select: { id: true, slug: true, settings: true },
        })
    );

    const results: LibraryReminderResult[] = [];
    for (const course of courses) {
        if (!isFeatureEnabled(course.settings, LIBRARY_FEATURE)) continue;
        try {
            results.push(await runForCourse(course.id, course.slug, today, tomorrow));
        } catch (error) {
            console.error(`[library-reminders] ${course.slug} failed:`, error instanceof Error ? error.message : error);
        }
    }
    return results;
}

async function runForCourse(courseId: string, slug: string, today: string, tomorrow: string): Promise<LibraryReminderResult> {
    const ctx = { courseId, isSuperAdmin: false };
    const loans = await withCourseContext(ctx, (tx) =>
        tx.libraryLoan.findMany({
            where: {
                courseId,
                status: "BORROWED",
                OR: [
                    { dueDate: tomorrow, NOT: { reminderSentFor: tomorrow } },
                    { dueDate: tomorrow, reminderSentFor: null },
                    { dueDate: { lt: today }, NOT: { overdueNotifiedOn: today } },
                    { dueDate: { lt: today }, overdueNotifiedOn: null },
                ],
            },
            include: { book: { select: { title: true } } },
        })
    );

    const result: LibraryReminderResult = { course: slug, dueTomorrow: 0, overdue: 0, sent: 0 };
    for (const loan of loans) {
        const overdue = loan.dueDate < today;
        if (overdue) result.overdue++;
        else result.dueTomorrow++;

        const lateBy = daysBetween(loan.dueDate, today);
        const mail = await sendLibraryMailToStudent({
            courseId,
            batchName: loan.studentBatchName,
            roll: loan.studentRoll,
            studentName: loan.studentName,
            heading: overdue
                ? `বই ফেরতের সময় পেরিয়ে গেছে: ${loan.book.title}`
                : `আগামীকাল বই ফেরতের শেষ দিন: ${loan.book.title}`,
            lines: overdue
                ? [
                      `ফেরতের তারিখ ছিল ${loan.dueDate} — ${lateBy} দিন দেরি হয়েছে।`,
                      "অনুগ্রহ করে যত দ্রুত সম্ভব বইটি লাইব্রেরিতে ফেরত দিন, অথবা পোর্টাল থেকে মেয়াদ বাড়ানোর আবেদন করুন।",
                  ]
                : [
                      `ফেরতের তারিখ: ${loan.dueDate}`,
                      "সময়মতো বইটি ফেরত দিন। আরও সময় লাগলে পোর্টাল থেকে মেয়াদ বাড়ানোর আবেদন করতে পারেন।",
                  ],
        }).catch((error) => {
            console.error(`[library-reminders] mail for loan ${loan.id} failed:`, error instanceof Error ? error.message : error);
            return { sent: 0, failed: 1 } as DispatchResult;
        });

        // "Disabled" / "no address" won't change by tomorrow — record it so we
        // don't re-check every run; a real send failure is retried.
        const delivered = Boolean(mail.sent) || mail.skipped === "disabled" || mail.skipped === "no-recipients";
        if (mail.sent) result.sent++;
        if (!delivered) continue;
        await withCourseContext(ctx, (tx) =>
            tx.libraryLoan.update({
                where: { id: loan.id },
                data: overdue ? { overdueNotifiedOn: today } : { reminderSentFor: loan.dueDate },
            })
        );
    }
    return result;
}
