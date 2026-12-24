import { withCourseContext } from './db';
import { isFeatureEnabled } from './features';
import { formatDeadline } from './homeworkDeadline';
import { formatMarks } from './homeworkGrading';
import { isMailConfigured, paragraphs, renderEmail, sendBulkMail, sendMail } from './mailer';
import { pushStudentNotification } from './studentNotifications';

/**
 * Notifications for things students would otherwise only discover by looking —
 * a new notice, a new homework assignment. Each one goes to the bell in the
 * student portal (see ./studentNotifications), and by email when the course
 * has email notifications on.
 *
 * Every entry point here is fire-and-forget: the notice or assignment has
 * already been saved by the time we get called, and a mail server that is
 * down must never turn a successful save into an error for the teacher.
 */

export const EMAIL_NOTIFICATIONS_FEATURE = 'email_notifications';

function portalUrl(slug: string, path = ''): string {
    const base = (process.env.BASE_DOMAIN || process.env.NEXT_PUBLIC_BASE_DOMAIN || 'tasm-skill.asf.bd').toLowerCase();
    return `https://${slug}.${base}${path}`;
}

interface CourseMailContext {
    id: string;
    slug: string;
    name: string;
    settings: unknown;
}

async function loadCourse(courseId: string): Promise<CourseMailContext | null> {
    return withCourseContext({ courseId, isSuperAdmin: true }, (tx) =>
        tx.course.findUnique({
            where: { id: courseId },
            select: { id: true, slug: true, name: true, settings: true },
        })
    );
}

/**
 * Student addresses for a course, optionally one batch.
 *
 * The roster (`batch_students`) decides WHO gets the mail: only students
 * enrolled in the target batch, and only while they are still in the course.
 * Their address is taken from the roster row and from their portal login, so
 * a student who registered with a different email still hears about it —
 * but a login only counts when its batch + roll is on that roster. That keeps
 * a dropped student, or a login whose batch no longer matches, from getting
 * another batch's homework.
 *
 * `batchName` of "all" (an explicit course-wide homework / notice) means every
 * batch that is currently running; a finished batch is not mailed.
 */
async function studentEmails(courseId: string, batchName?: string | null): Promise<string[]> {
    const scoped = batchName && batchName !== 'all' ? batchName.trim() : null;

    const [users, roster] = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => [
        await tx.user.findMany({
            where: {
                courseId,
                role: 'student',
                deletedAt: null,
                ...(scoped ? { studentBatchName: scoped } : {}),
            },
            select: { email: true, studentBatchName: true, studentRoll: true },
        }),
        await tx.batchStudent.findMany({
            where: scoped
                ? // Someone who left the course should stop hearing from it.
                  { courseId, batchName: scoped, courseStatus: { in: ['Running', 'Completed'] } }
                : { courseId, courseStatus: 'Running', batchType: 'Running', batch: { status: 'active' } },
            select: { email: true, batchName: true, roll: true },
        }),
    ]);

    const enrolled = new Set(roster.map((r) => `${r.batchName}::${r.roll}`));
    const linkedLogins = users.filter((u) => enrolled.has(`${u.studentBatchName}::${u.studentRoll}`));

    const addresses = [...roster, ...linkedLogins]
        .map((r) => r.email?.trim().toLowerCase())
        .filter((e): e is string => Boolean(e) && e!.includes('@'));

    return [...new Set(addresses)];
}

/** How many enrolled students still have no portal login. */
export async function countStudentsWithoutLogin(courseId: string): Promise<number> {
    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const [roster, users] = await Promise.all([
            tx.batchStudent.findMany({
                where: { courseId, courseStatus: 'Running' },
                select: { batchName: true, roll: true },
            }),
            tx.user.findMany({
                where: { courseId, role: 'student', deletedAt: null },
                select: { studentBatchName: true, studentRoll: true },
            }),
        ]);
        const registered = new Set(users.map((u) => `${u.studentBatchName}::${u.studentRoll}`));
        return roster.filter((r) => !registered.has(`${r.batchName}::${r.roll}`)).length;
    });
}

export interface DispatchResult {
    skipped?: 'disabled' | 'not-configured' | 'no-recipients' | 'no-course';
    sent?: number;
    failed?: number;
}

async function dispatch(
    courseId: string,
    batchName: string | null,
    build: (course: CourseMailContext) => { subject: string; html: string }
): Promise<DispatchResult> {
    if (!isMailConfigured()) return { skipped: 'not-configured' };

    const course = await loadCourse(courseId);
    if (!course) return { skipped: 'no-course' };
    if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) return { skipped: 'disabled' };

    const recipients = await studentEmails(courseId, batchName);
    if (!recipients.length) return { skipped: 'no-recipients' };

    const { subject, html } = build(course);
    return sendBulkMail({ courseName: course.name, subject, html, recipients });
}

/**
 * Runs a dispatch without making the caller wait or fail.
 *
 * The HTTP handler has already done its real work; mail is a side effect, so
 * errors are logged rather than surfaced.
 */
export function dispatchInBackground(label: string, run: () => Promise<DispatchResult>): void {
    void run()
        .then((result) => {
            if (result.skipped) console.info(`[notify] ${label} skipped: ${result.skipped}`);
            else console.info(`[notify] ${label} sent=${result.sent} failed=${result.failed}`);
        })
        .catch((error) => {
            console.error(`[notify] ${label} failed:`, error instanceof Error ? error.message : error);
        });
}

/** Batches for the in-portal notification; no batch or "all" means every running one. */
const inAppBatches = (batchName?: string | null) =>
    ({ batchNames: batchName && batchName !== 'all' ? [batchName] : ('all' as const) });

export function notifyStudentsOfNotice(notice: {
    id: string;
    courseId: string;
    /** Target batch, or "all"/null for every student in the course. */
    batchName?: string | null;
    title: string;
    description: string;
    priority?: string | null;
}): void {
    pushStudentNotification(notice.courseId, inAppBatches(notice.batchName), {
        type: 'notice',
        title: `নোটিশ: ${notice.title}`,
        lines: [notice.description],
        href: '/student-dashboard',
        refKey: `notice:${notice.id}`,
    });
    dispatchInBackground(`notice "${notice.title}"`, () =>
        dispatch(notice.courseId, notice.batchName ?? null, (course) => ({
            subject:
                notice.priority === 'urgent' || notice.priority === 'high'
                    ? `[জরুরি] ${notice.title}`
                    : notice.title,
            html: renderEmail({
                courseName: course.name,
                heading: notice.title,
                bodyHtml: paragraphs(notice.description),
                ctaLabel: 'পোর্টালে দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard'),
                footerNote: 'আপনি এই কোর্সের ছাত্র হিসেবে এই বার্তাটি পেয়েছেন।',
            }),
        }))
    );
}

export function notifyStudentsOfAssignment(assignment: {
    id: string;
    courseId: string;
    title: string;
    batchName: string | null;
    deadlineDate?: string | null;
    deadlineTime?: string | null;
    teacherName?: string | null;
    totalMarks?: number | null;
}): void {
    pushStudentNotification(assignment.courseId, inAppBatches(assignment.batchName), {
        type: 'homework',
        title: `নতুন হোমওয়ার্ক: ${assignment.title}`,
        lines: [
            assignment.teacherName && `শিক্ষক: ${assignment.teacherName}`,
            assignment.deadlineDate &&
                `জমা দেওয়ার শেষ সময়: ${formatDeadline(assignment.deadlineDate, assignment.deadlineTime)}`,
            !!assignment.totalMarks && `মোট মার্কস: ${formatMarks(assignment.totalMarks)}`,
        ],
        href: '/student-dashboard/homework',
        refKey: `homework:${assignment.id}`,
    });
    dispatchInBackground(`assignment "${assignment.title}"`, () =>
        dispatch(assignment.courseId, assignment.batchName, (course) => ({
            subject: `নতুন হোমওয়ার্ক: ${assignment.title}`,
            html: renderEmail({
                courseName: course.name,
                heading: `নতুন হোমওয়ার্ক: ${assignment.title}`,
                bodyHtml: paragraphs(
                    [
                        assignment.teacherName ? `শিক্ষক: ${assignment.teacherName}` : null,
                        assignment.deadlineDate ? `জমা দেওয়ার শেষ সময়: ${formatDeadline(assignment.deadlineDate, assignment.deadlineTime)}` : null,
                        'পোর্টালে লগইন করে সময়মতো জমা দিন।',
                    ]
                        .filter(Boolean)
                        .join('\n')
                ),
                ctaLabel: 'হোমওয়ার্ক দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/homework'),
                footerNote: 'আপনি এই কোর্সের ছাত্র হিসেবে এই বার্তাটি পেয়েছেন।',
            }),
        }))
    );
}

const quizBatches = (names: string[]) => (names.length && !names.includes('all') ? names : ('all' as const));

export function notifyStudentsOfQuiz(quiz: {
    id: string;
    courseId: string;
    title: string;
    batchName: string | null;
    /** The batches it is really for, when there are several (the email goes to everyone then). */
    batchNames: string[];
    scheduleEnd?: string | null;
    teacherName?: string | null;
}): void {
    pushStudentNotification(quiz.courseId, { batchNames: quizBatches(quiz.batchNames) }, {
        type: 'quiz',
        title: `নতুন কুইজ: ${quiz.title}`,
        lines: [quiz.teacherName && `শিক্ষক: ${quiz.teacherName}`],
        href: '/student-dashboard/quiz',
        refKey: `quiz:${quiz.id}`,
    });
    dispatchInBackground(`quiz "${quiz.title}"`, () =>
        dispatch(quiz.courseId, quiz.batchName, (course) => ({
            subject: `নতুন কুইজ: ${quiz.title}`,
            html: renderEmail({
                courseName: course.name,
                heading: `নতুন কুইজ: ${quiz.title}`,
                bodyHtml: paragraphs(
                    [
                        quiz.teacherName ? `শিক্ষক: ${quiz.teacherName}` : null,
                        quiz.scheduleEnd ? `শেষ সময়: ${quiz.scheduleEnd}` : null,
                        'পোর্টালে লগইন করে সময়মতো কুইজ দিন।',
                    ]
                        .filter(Boolean)
                        .join('\n')
                ),
                ctaLabel: 'কুইজ দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/quiz'),
                footerNote: 'আপনি এই কোর্সের ছাত্র হিসেবে এই বার্তাটি পেয়েছেন।',
            }),
        }))
    );
}

/**
 * Tells a batch a quiz's results are up. A separate, explicit action (like
 * notifyStudentsOfResults) rather than firing on every attempt submission.
 */
export function notifyStudentsOfQuizResults(released: {
    quizId: string;
    courseId: string;
    batchName: string | null;
    batchNames: string[];
    quizTitle: string;
}): void {
    pushStudentNotification(released.courseId, { batchNames: quizBatches(released.batchNames) }, {
        type: 'result',
        title: `কুইজের ফলাফল প্রকাশিত: ${released.quizTitle}`,
        href: '/student-dashboard/quiz',
        refKey: `quiz-result:${released.quizId}`,
    });
    dispatchInBackground(`quiz results for "${released.quizTitle}"`, () =>
        dispatch(released.courseId, released.batchName, (course) => ({
            subject: `ফলাফল প্রকাশিত: ${released.quizTitle}`,
            html: renderEmail({
                courseName: course.name,
                heading: 'কুইজের ফলাফল প্রকাশিত হয়েছে',
                bodyHtml: paragraphs(
                    [`কুইজ: ${released.quizTitle}`, 'পোর্টালে লগইন করে আপনার ফলাফল দেখুন।'].join('\n')
                ),
                ctaLabel: 'ফলাফল দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/quiz'),
                footerNote: 'আপনি এই কোর্সের ছাত্র হিসেবে এই বার্তাটি পেয়েছেন।',
            }),
        }))
    );
}

/** One student's address, from their login or the roster, whichever exists. */
async function studentEmail(courseId: string, batchName: string, roll: string): Promise<string | null> {
    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const [user, rosterRow] = await Promise.all([
            tx.user.findFirst({
                where: { courseId, role: 'student', deletedAt: null, studentBatchName: batchName, studentRoll: roll },
                select: { email: true },
            }),
            tx.batchStudent.findUnique({
                where: { courseId_batchName_roll: { courseId, batchName, roll } },
                select: { email: true },
            }),
        ]);
        const found = user?.email ?? rosterRow?.email ?? null;
        return found && found.includes('@') ? found.trim().toLowerCase() : null;
    });
}

export function notifyStudentOfLeaveDecision(decision: {
    id: string;
    courseId: string;
    batchName: string;
    roll: string;
    studentName: string;
    status: 'APPROVED' | 'REJECTED' | 'PENDING';
    startDate: string;
    endDate: string;
    reviewNote?: string | null;
}): void {
    // A leave still waiting on a decision is not news to the student.
    if (decision.status === 'PENDING') return;

    const approved = decision.status === 'APPROVED';

    pushStudentNotification(decision.courseId, decision, {
        type: 'leave',
        title: approved ? 'আপনার ছুটির আবেদন মঞ্জুর হয়েছে' : 'আপনার ছুটির আবেদন মঞ্জুর হয়নি',
        lines: [
            `ছুটির সময়: ${decision.startDate} — ${decision.endDate}`,
            decision.reviewNote && `মন্তব্য: ${decision.reviewNote}`,
        ],
        href: '/student-dashboard/leave',
        refKey: `leave:${decision.id}`,
    });

    dispatchInBackground(`leave ${decision.status} for ${decision.batchName}/${decision.roll}`, async () => {
        if (!isMailConfigured()) return { skipped: 'not-configured' as const };
        // With the leave portal on, it sends its own decision emails.
        const { isLeavePortalActive } = await import('./leavePortal/feed');
        if (await isLeavePortalActive(decision.courseId)) return { skipped: 'disabled' as const };

        const course = await loadCourse(decision.courseId);
        if (!course) return { skipped: 'no-course' as const };
        if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) {
            return { skipped: 'disabled' as const };
        }

        const to = await studentEmail(decision.courseId, decision.batchName, decision.roll);
        if (!to) return { skipped: 'no-recipients' as const };

        const heading = approved ? 'আপনার ছুটির আবেদন মঞ্জুর হয়েছে' : 'আপনার ছুটির আবেদন মঞ্জুর হয়নি';
        const ok = await sendMail({
            courseName: course.name,
            to: [to],
            subject: heading,
            html: renderEmail({
                courseName: course.name,
                heading,
                bodyHtml: paragraphs(
                    [
                        `${decision.studentName} (রোল ${decision.roll}),`,
                        `ছুটির সময়: ${decision.startDate} — ${decision.endDate}`,
                        decision.reviewNote ? `মন্তব্য: ${decision.reviewNote}` : null,
                        approved
                            ? 'এই দিনগুলোর অনুপস্থিতি আপনার উপস্থিতির হিসাবে ধরা হবে না।'
                            : 'আবেদনটি মঞ্জুর হয়নি — ক্লাসে উপস্থিত থাকুন। প্রয়োজনে অ্যাডমিনের সাথে কথা বলুন।',
                    ]
                        .filter(Boolean)
                        .join('\n')
                ),
                ctaLabel: 'পোর্টালে দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/leave'),
            }),
        });
        return ok ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
    });
}

export function notifyStudentOfAttendanceCorrection(decision: {
    /** The roll call it is about: the notification opens that session. */
    sessionId: string;
    courseId: string;
    batchName: string;
    roll: string;
    studentName: string;
    approved: boolean;
    date: string;
    /** The status the day was set to on approval (the reviewer's choice). */
    appliedLabel: string | null;
    reviewNote?: string | null;
}): void {
    const { approved } = decision;

    pushStudentNotification(decision.courseId, decision, {
        type: 'attendance',
        title: approved ? 'হাজিরা সংশোধনের আবেদন মঞ্জুর হয়েছে' : 'হাজিরা সংশোধনের আবেদন নাকচ হয়েছে',
        lines: [
            decision.date,
            approved && `এই সেশনের হাজিরা এখন "${decision.appliedLabel}"।`,
            decision.reviewNote && `মন্তব্য: ${decision.reviewNote}`,
            !approved && 'কারণটি দেখে প্রয়োজন হলে আবার আবেদন করতে পারবেন।',
        ],
        href: `/student-dashboard/attendance?session=${encodeURIComponent(decision.sessionId)}`,
        refKey: `attendance:${decision.sessionId}`,
    });

    dispatchInBackground(
        `attendance correction ${approved ? 'approved' : 'rejected'} for ${decision.batchName}/${decision.roll}`,
        async () => {
            if (!isMailConfigured()) return { skipped: 'not-configured' as const };

            const course = await loadCourse(decision.courseId);
            if (!course) return { skipped: 'no-course' as const };
            if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) {
                return { skipped: 'disabled' as const };
            }

            const to = await studentEmail(decision.courseId, decision.batchName, decision.roll);
            if (!to) return { skipped: 'no-recipients' as const };

            const heading = approved
                ? 'আপনার হাজিরা সংশোধনের আবেদন মঞ্জুর হয়েছে'
                : 'আপনার হাজিরা সংশোধনের আবেদন মঞ্জুর হয়নি';
            const ok = await sendMail({
                courseName: course.name,
                to: [to],
                subject: heading,
                html: renderEmail({
                    courseName: course.name,
                    heading,
                    bodyHtml: paragraphs(
                        [
                            `${decision.studentName} (রোল ${decision.roll}),`,
                            `তারিখ: ${decision.date}`,
                            approved
                                ? `এই দিনের হাজিরা এখন "${decision.appliedLabel}" হিসেবে ধরা হয়েছে।`
                                : 'এই দিনের হাজিরা আগের মতোই আছে।',
                            decision.reviewNote ? `মন্তব্য: ${decision.reviewNote}` : null,
                            approved ? null : 'প্রয়োজন হলে পোর্টাল থেকে আবার আবেদন করতে পারবেন।',
                        ]
                            .filter(Boolean)
                            .join('\n')
                    ),
                    ctaLabel: 'আমার উপস্থিতি দেখুন',
                    ctaUrl: portalUrl(course.slug, '/student-dashboard/attendance'),
                }),
            });
            return ok ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
        }
    );
}

/**
 * Tells a batch their results are up.
 *
 * Deliberately a separate, explicit action rather than a side effect of
 * saving the results grid — that grid is saved row by row while marks are
 * still being typed, and every save would be another mail.
 */
export function notifyStudentsOfResults(published: {
    courseId: string;
    batchName: string;
    examName?: string | null;
}): void {
    pushStudentNotification(published.courseId, { batchNames: [published.batchName] }, {
        type: 'result',
        title: published.examName ? `ফলাফল প্রকাশিত: ${published.examName}` : 'আপনার পরীক্ষার ফলাফল প্রকাশিত হয়েছে',
        href: '/student-dashboard/results',
    });
    dispatchInBackground(`results for ${published.batchName}`, () =>
        dispatch(published.courseId, published.batchName, (course) => ({
            subject: published.examName
                ? `ফলাফল প্রকাশিত: ${published.examName}`
                : 'আপনার পরীক্ষার ফলাফল প্রকাশিত হয়েছে',
            html: renderEmail({
                courseName: course.name,
                heading: 'পরীক্ষার ফলাফল প্রকাশিত হয়েছে',
                bodyHtml: paragraphs(
                    [
                        published.examName ? `পরীক্ষা: ${published.examName}` : null,
                        `ব্যাচ: ${published.batchName}`,
                        'পোর্টালে লগইন করে আপনার ফলাফল দেখুন।',
                    ]
                        .filter(Boolean)
                        .join('\n')
                ),
                ctaLabel: 'ফলাফল দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/results'),
                footerNote: 'আপনি এই কোর্সের ছাত্র হিসেবে এই বার্তাটি পেয়েছেন।',
            }),
        }))
    );
}

/** Teacher returned a graded homework, or changed a grade the student already sees. */
export function notifyStudentOfHomeworkReturned(returned: {
    submissionId: string;
    feedback: string | null;
    teacherName: string;
    /** A later edit: shown under the bell only, no second email. */
    updated?: boolean;
    courseId: string;
    batchName: string;
    roll: string;
    studentName: string;
    homeworkTitle: string;
    marks: number | null;
    totalMarks: number | null;
}): void {
    const hasMarks = returned.marks !== null && !!returned.totalMarks;
    pushStudentNotification(returned.courseId, returned, {
        type: 'marks',
        title: returned.updated
            ? `মার্কস/ফিডব্যাক আপডেট হয়েছে: ${returned.homeworkTitle}`
            : `হোমওয়ার্ক চেক করা হয়েছে: ${returned.homeworkTitle}`,
        lines: [
            hasMarks && `আপনি পেয়েছেন: ${formatMarks(returned.marks)} / ${formatMarks(returned.totalMarks)}`,
            returned.feedback && `ফিডব্যাক: ${returned.feedback}`,
            `শিক্ষক: ${returned.teacherName}`,
        ],
        href: `/student-dashboard/homework?submission=${encodeURIComponent(returned.submissionId)}`,
        refKey: `homework-return:${returned.submissionId}`,
    });
    if (returned.updated) return;

    dispatchInBackground(`homework returned to ${returned.batchName}/${returned.roll}`, async () => {
        if (!isMailConfigured()) return { skipped: 'not-configured' as const };

        const course = await loadCourse(returned.courseId);
        if (!course) return { skipped: 'no-course' as const };
        if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) {
            return { skipped: 'disabled' as const };
        }

        const to = await studentEmail(returned.courseId, returned.batchName, returned.roll);
        if (!to) return { skipped: 'no-recipients' as const };

        const heading = `হোমওয়ার্ক চেক করা হয়েছে: ${returned.homeworkTitle}`;
        const ok = await sendMail({
            courseName: course.name,
            to: [to],
            subject: heading,
            html: renderEmail({
                courseName: course.name,
                heading,
                bodyHtml: paragraphs(
                    [
                        `${returned.studentName} (রোল ${returned.roll}),`,
                        returned.marks !== null && returned.totalMarks
                            ? `আপনি পেয়েছেন: ${returned.marks} / ${returned.totalMarks}`
                            : null,
                        'টিচারের ফিডব্যাক ও কমেন্ট পোর্টালের Homework পেজে দেখুন।',
                    ]
                        .filter(Boolean)
                        .join('\n')
                ),
                ctaLabel: 'পোর্টালে দেখুন',
                ctaUrl: portalUrl(course.slug, '/student-dashboard/homework'),
            }),
        });
        return ok ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
    });
}

/**
 * Book library: one message to one student (decision on a request, an
 * extension, a due-date reminder, an overdue alert). Returns whether a mail
 * actually went out, so the daily job only records reminders it delivered.
 * Same gate as every other student mail: the course's email_notifications.
 */
export async function sendLibraryMailToStudent(message: {
    courseId: string;
    batchName: string;
    roll: string;
    studentName: string;
    heading: string;
    lines: (string | null | undefined)[];
}): Promise<DispatchResult> {
    if (!isMailConfigured()) return { skipped: 'not-configured' };

    const course = await loadCourse(message.courseId);
    if (!course) return { skipped: 'no-course' };
    if (!isFeatureEnabled(course.settings, EMAIL_NOTIFICATIONS_FEATURE)) return { skipped: 'disabled' };

    const to = await studentEmail(message.courseId, message.batchName, message.roll);
    if (!to) return { skipped: 'no-recipients' };

    const ok = await sendMail({
        courseName: course.name,
        to: [to],
        subject: message.heading,
        html: renderEmail({
            courseName: course.name,
            heading: message.heading,
            bodyHtml: paragraphs(
                [`${message.studentName} (রোল ${message.roll}),`, ...message.lines].filter(Boolean).join('\n')
            ),
            ctaLabel: 'লাইব্রেরি দেখুন',
            ctaUrl: portalUrl(course.slug, '/student-dashboard/library'),
        }),
    });
    return ok ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
}

/** Fire-and-forget wrapper for request handlers. */
export function notifyStudentOfLibraryUpdate(message: Parameters<typeof sendLibraryMailToStudent>[0]): void {
    pushStudentNotification(message.courseId, message, {
        type: 'library',
        title: message.heading,
        lines: message.lines,
        href: '/student-dashboard/library',
    });
    dispatchInBackground(`library "${message.heading}" for ${message.batchName}/${message.roll}`, () =>
        sendLibraryMailToStudent(message)
    );
}
