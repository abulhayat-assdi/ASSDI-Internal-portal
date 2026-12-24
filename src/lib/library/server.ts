import "server-only";

import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import type { JWTPayload } from "@/lib/auth";
import { isFeatureEnabled } from "@/lib/features";
import { notifyStudentOfLibraryUpdate } from "@/lib/notifications";
import {
    ACTIVE_LOAN_STATUSES,
    BORROWED_AT_LEAST_ONCE,
    DEFAULT_MAX_LOAN_DAYS,
    STAFF_LOAN_ACTIONS,
    copyCounts,
    isValidDateString,
    removesCopy,
    staffTransition,
    todayInDhaka,
    validateExtension,
    validateMaxLoanDays,
    validateRequestWindow,
    validateTotalCopies,
    type StaffLoanAction,
} from "./rules";
import { BULK_MAX_ROWS, bookKey, validateBulkRows, type BulkRowInput } from "./bulk";

export const LIBRARY_FEATURE = "library";

type Tx = Prisma.TransactionClient;

/** A refusal the user should see, with the HTTP status to send. */
export class LibraryError extends Error {
    constructor(message: string, public status = 400) {
        super(message);
    }
}

function insist(condition: unknown, message: string, status = 400): asserts condition {
    if (!condition) throw new LibraryError(message, status);
}

function cleanText(value: unknown, max: number): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim().slice(0, max);
    return trimmed || null;
}

function isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** One course, or null for the central library (every course at once). */
export type LibraryScope = string | null;

function ctx(scope: LibraryScope) {
    return { courseId: scope, isSuperAdmin: scope === null };
}

const inScope = (scope: LibraryScope) => (scope === null ? {} : { courseId: scope });

/**
 * Runs `fn` seeing every course's rows. A book's copies are shared by all its
 * courses, so counting what is out needs the loans the caller's own course
 * cannot see. Await it alone: anything else running on this transaction
 * meanwhile would be unscoped too. If `fn` throws, the transaction rolls back
 * and the setting goes with it.
 */
async function acrossCourses<T>(tx: Tx, scope: LibraryScope, fn: () => Promise<T>): Promise<T> {
    if (scope === null) return fn();
    await tx.$executeRaw`SELECT set_config('app.is_super_admin', 'true', true)`;
    const result = await fn();
    await tx.$executeRaw`SELECT set_config('app.is_super_admin', 'false', true)`;
    return result;
}

/**
 * Writes that lock a book row queue behind each other on a busy moment (a
 * class all asking at once); give them longer than Prisma's 2s default to get
 * a connection rather than failing.
 */
const LOCKING_TX = { maxWait: 10_000, timeout: 15_000 };

async function assertEnabled(tx: Tx, courseId: string): Promise<void> {
    const course = await tx.course.findUnique({ where: { id: courseId }, select: { settings: true } });
    insist(course && isFeatureEnabled(course.settings, LIBRARY_FEATURE), "এই কোর্সে লাইব্রেরি চালু নেই।", 403);
}

async function maxLoanDays(tx: Tx, courseId: string): Promise<number> {
    const row = await tx.librarySettings.findUnique({ where: { courseId }, select: { maxLoanDays: true } });
    return row?.maxLoanDays ?? DEFAULT_MAX_LOAN_DAYS;
}

/** Active (copy-holding) loans per book, in every course. */
async function activeCountByBook(tx: Tx, scope: LibraryScope, bookIds?: string[]): Promise<Map<string, number>> {
    const rows = await acrossCourses(tx, scope, () =>
        tx.libraryLoan.groupBy({
            by: ["bookId"],
            where: {
                status: { in: [...ACTIVE_LOAN_STATUSES] },
                ...(bookIds ? { bookId: { in: bookIds } } : {}),
            },
            _count: { _all: true },
        })
    );
    return new Map(rows.map((r) => [r.bookId, r._count._all]));
}

/** Serialises everything that changes how many copies of one book are out. */
async function lockBook(tx: Tx, bookId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM library_books WHERE id = ${bookId} FOR UPDATE`;
}

const actorName = (actor: JWTPayload) => actor.displayName || actor.email || "Staff";

// ============================================================ student side

interface StudentIdentity {
    uid: string;
    name: string;
    roll: string;
    batchName: string;
    canBorrow: boolean;
    blockedReason: string | null;
}

async function studentIdentity(tx: Tx, session: JWTPayload, courseId: string): Promise<StudentIdentity> {
    const user = await tx.user.findUnique({
        where: { id: session.id },
        select: { displayName: true, studentBatchName: true, studentRoll: true },
    });
    const batchName = user?.studentBatchName || session.studentBatchName || "";
    const roll = user?.studentRoll || session.studentRoll || "";
    let name = user?.displayName || session.displayName || "";
    let canBorrow = Boolean(batchName && roll);
    let blockedReason: string | null = canBorrow ? null : "আপনার প্রোফাইলে ব্যাচ ও রোল নেই — অ্যাডমিনের সাথে যোগাযোগ করুন।";

    if (batchName && roll) {
        const [batch, roster] = await Promise.all([
            tx.batch.findUnique({ where: { courseId_name: { courseId, name: batchName } }, select: { status: true } }),
            tx.batchStudent.findUnique({
                where: { courseId_batchName_roll: { courseId, batchName, roll } },
                select: { name: true, batchType: true, courseStatus: true },
            }),
        ]);
        if (roster?.name) name = roster.name;
        const finished =
            batch?.status === "archived" ||
            roster?.batchType === "Completed" ||
            (roster && roster.courseStatus !== "Running");
        if (finished) {
            canBorrow = false;
            blockedReason = "আপনার কোর্স/ব্যাচ শেষ হয়েছে, তাই নতুন বই নেওয়া যাবে না।";
        }
    }
    return { uid: session.id, name: name || roll, roll, batchName, canBorrow, blockedReason };
}

export interface CatalogHolder {
    roll: string;
    name: string;
    batchName: string;
    /** Set when the holder is in another course that shares the book. */
    courseName: string | null;
    status: string;
    dueDate: string;
}

/** Everything the student library page shows. */
export async function getStudentLibrary(session: JWTPayload) {
    const courseId = session.courseId!;
    return withCourseContext(ctx(courseId), async (tx) => {
        await assertEnabled(tx, courseId);
        const me = await studentIdentity(tx, session, courseId);
        const books = await tx.libraryBook.findMany({
            where: { isArchived: false, courses: { some: { courseId } } },
            orderBy: { title: "asc" },
            select: { id: true, title: true, author: true, category: true, description: true, coverUrl: true, totalCopies: true },
        });
        const activeLoans = await acrossCourses(tx, courseId, () =>
            tx.libraryLoan.findMany({
                where: { bookId: { in: books.map((b) => b.id) }, status: { in: [...ACTIVE_LOAN_STATUSES] } },
                select: {
                    bookId: true, courseId: true, studentRoll: true, studentName: true, studentBatchName: true,
                    status: true, dueDate: true, course: { select: { name: true } },
                },
                orderBy: { dueDate: "asc" },
            })
        );
        const [myLoans, maxDays] = await Promise.all([
            tx.libraryLoan.findMany({
                where: { courseId, studentUid: session.id },
                orderBy: { requestedAt: "desc" },
                take: 100,
                include: {
                    book: { select: { title: true, author: true, coverUrl: true } },
                    extensions: { orderBy: { requestedAt: "desc" } },
                },
            }),
            maxLoanDays(tx, courseId),
        ]);

        const holdersByBook = new Map<string, CatalogHolder[]>();
        for (const loan of activeLoans) {
            const list = holdersByBook.get(loan.bookId) ?? [];
            list.push({
                roll: loan.studentRoll,
                name: loan.studentName,
                batchName: loan.studentBatchName,
                courseName: loan.courseId === courseId ? null : loan.course.name,
                status: loan.status,
                dueDate: loan.dueDate,
            });
            holdersByBook.set(loan.bookId, list);
        }

        const catalog = books.map((book) => {
            const holders = holdersByBook.get(book.id) ?? [];
            const counts = copyCounts(book.totalCopies, holders.length);
            return {
                ...book,
                ...counts,
                // Who has it is shown once the shelf is empty — that's when it matters.
                holders: counts.available === 0 ? holders : [],
            };
        });

        const current = myLoans.find((l) => (ACTIVE_LOAN_STATUSES as readonly string[]).includes(l.status)) ?? null;

        return {
            today: todayInDhaka(),
            maxLoanDays: maxDays,
            me: { name: me.name, roll: me.roll, batchName: me.batchName, canBorrow: me.canBorrow, blockedReason: me.blockedReason },
            books: catalog,
            currentLoan: current,
            history: myLoans,
        };
    });
}

export async function requestLoan(
    session: JWTPayload,
    input: { bookId: unknown; startDate: unknown; dueDate: unknown; note: unknown }
) {
    const courseId = session.courseId!;
    insist(typeof input.bookId === "string" && input.bookId, "কোন বই নেবেন সেটা বেছে নিন।");
    const bookId = input.bookId as string;

    try {
        return await withCourseContext(ctx(courseId), async (tx) => {
            await assertEnabled(tx, courseId);
            const me = await studentIdentity(tx, session, courseId);
            insist(me.canBorrow, me.blockedReason || "এখন বই নেওয়া যাবে না।", 403);

            const window = validateRequestWindow({
                startDate: input.startDate,
                dueDate: input.dueDate,
                maxLoanDays: await maxLoanDays(tx, courseId),
                today: todayInDhaka(),
            });
            insist(window.ok, window.ok ? "" : window.error);

            const existing = await tx.libraryLoan.findFirst({
                where: { courseId, studentUid: me.uid, status: { in: [...ACTIVE_LOAN_STATUSES] } },
                include: { book: { select: { title: true } } },
            });
            insist(
                !existing,
                `একবারে একটাই বই নেওয়া যায়। আপনার "${existing?.book.title}" এখনো সক্রিয় আছে — সেটা ফেরত দেওয়ার পর নতুন বই নিতে পারবেন।`,
                409
            );

            await lockBook(tx, bookId);
            const book = await tx.libraryBook.findFirst({
                where: { id: bookId, isArchived: false, courses: { some: { courseId } } },
            });
            insist(book, "বইটি পাওয়া যায়নি।", 404);
            const out = (await activeCountByBook(tx, courseId, [bookId])).get(bookId) ?? 0;
            insist(copyCounts(book.totalCopies, out).available > 0, "দুঃখিত, এই বইয়ের কোনো কপি এখন অ্যাভেলেবল নেই।", 409);

            return tx.libraryLoan.create({
                data: {
                    courseId,
                    bookId,
                    studentUid: me.uid,
                    studentName: me.name,
                    studentRoll: me.roll,
                    studentBatchName: me.batchName,
                    startDate: input.startDate as string,
                    dueDate: input.dueDate as string,
                    requestNote: cleanText(input.note, 500),
                },
            });
        }, LOCKING_TX);
    } catch (error) {
        if (isUniqueViolation(error)) {
            throw new LibraryError("আপনার ইতিমধ্যে একটা সক্রিয় বই বা রিকোয়েস্ট আছে।", 409);
        }
        throw error;
    }
}

/** A student withdraws a request before collecting the book. */
export async function cancelOwnLoan(session: JWTPayload, loanId: unknown) {
    const courseId = session.courseId!;
    insist(typeof loanId === "string" && loanId, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
    return withCourseContext(ctx(courseId), async (tx) => {
        const loan = await tx.libraryLoan.findFirst({ where: { id: loanId as string, courseId, studentUid: session.id } });
        insist(loan, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
        insist(
            loan.status === "PENDING" || loan.status === "APPROVED",
            "বই হাতে নেওয়ার পর রিকোয়েস্ট বাতিল করা যায় না — বইটি লাইব্রেরিতে ফেরত দিন।",
            409
        );
        return tx.libraryLoan.update({
            where: { id: loan.id },
            data: { status: "CANCELLED", closedAt: new Date(), closedByName: "Student" },
        });
    });
}

export async function requestExtension(
    session: JWTPayload,
    input: { loanId: unknown; requestedDueDate: unknown; reason: unknown }
) {
    const courseId = session.courseId!;
    insist(typeof input.loanId === "string" && input.loanId, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
    try {
        return await withCourseContext(ctx(courseId), async (tx) => {
            await assertEnabled(tx, courseId);
            const loan = await tx.libraryLoan.findFirst({
                where: { id: input.loanId as string, courseId, studentUid: session.id },
            });
            insist(loan, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
            insist(loan.status === "BORROWED", "বই হাতে থাকলেই কেবল মেয়াদ বাড়ানোর আবেদন করা যায়।", 409);

            const check = validateExtension({
                currentDueDate: loan.dueDate,
                requestedDueDate: input.requestedDueDate,
                maxLoanDays: await maxLoanDays(tx, courseId),
                today: todayInDhaka(),
            });
            insist(check.ok, check.ok ? "" : check.error);

            return tx.libraryExtension.create({
                data: {
                    courseId,
                    loanId: loan.id,
                    previousDueDate: loan.dueDate,
                    requestedDueDate: input.requestedDueDate as string,
                    reason: cleanText(input.reason, 500),
                },
            });
        });
    } catch (error) {
        if (isUniqueViolation(error)) {
            throw new LibraryError("আগের মেয়াদ বাড়ানোর আবেদনটি এখনো অপেক্ষমাণ আছে।", 409);
        }
        throw error;
    }
}

export async function cancelOwnExtension(session: JWTPayload, extensionId: unknown) {
    const courseId = session.courseId!;
    insist(typeof extensionId === "string" && extensionId, "আবেদন পাওয়া যায়নি।", 404);
    return withCourseContext(ctx(courseId), async (tx) => {
        const ext = await tx.libraryExtension.findFirst({
            where: { id: extensionId as string, courseId, status: "PENDING", loan: { studentUid: session.id } },
        });
        insist(ext, "আবেদন পাওয়া যায়নি।", 404);
        return tx.libraryExtension.update({ where: { id: ext.id }, data: { status: "CANCELLED", decidedAt: new Date() } });
    });
}

/** Badge count for the student sidebar: news since they last opened the page. */
export async function studentLibraryBadge(tx: Tx, courseId: string, studentUid: string, since: Date): Promise<number> {
    const today = todayInDhaka();
    const [updates, overdue] = await Promise.all([
        tx.libraryLoan.count({ where: { courseId, studentUid, studentUpdateAt: { gt: since } } }),
        tx.libraryLoan.count({ where: { courseId, studentUid, status: "BORROWED", dueDate: { lt: today } } }),
    ]);
    return updates + overdue;
}

/** Badge count for staff: requests and extension requests waiting on them. */
export async function staffLibraryBadge(tx: Tx, courseId: string): Promise<number> {
    const [loans, extensions] = await Promise.all([
        tx.libraryLoan.count({ where: { courseId, status: "PENDING" } }),
        tx.libraryExtension.count({ where: { courseId, status: "PENDING" } }),
    ]);
    return loans + extensions;
}

/** The same count over every course, for the central library page. */
export async function centralLibraryBadge(tx: Tx, courseId: LibraryScope): Promise<number> {
    return acrossCourses(tx, courseId, async () => {
        const loans = await tx.libraryLoan.count({ where: { status: "PENDING" } });
        return loans + (await tx.libraryExtension.count({ where: { status: "PENDING" } }));
    });
}

// ============================================================ staff side

const courseName = { select: { id: true, name: true } } as const;

/** Books, everything out or waiting, and settings: one course's, or (null) all. */
export async function getStaffOverview(scope: LibraryScope) {
    return withCourseContext(ctx(scope), async (tx) => {
        const outByBook = await activeCountByBook(tx, scope);
        const [books, activeLoans, pendingExtensions, borrowCounts] = await Promise.all([
            tx.libraryBook.findMany({
                where: scope === null ? {} : { courses: { some: { courseId: scope } } },
                orderBy: [{ isArchived: "asc" }, { title: "asc" }],
                include: { courses: { select: { courseId: true } } },
            }),
            tx.libraryLoan.findMany({
                where: { ...inScope(scope), status: { in: [...ACTIVE_LOAN_STATUSES] } },
                orderBy: [{ requestedAt: "asc" }],
                include: {
                    book: { select: { title: true, author: true, coverUrl: true } },
                    course: courseName,
                    extensions: { where: { status: "PENDING" } },
                },
            }),
            tx.libraryExtension.findMany({
                where: { ...inScope(scope), status: "PENDING" },
                orderBy: { requestedAt: "asc" },
                include: { loan: { include: { book: { select: { title: true } }, course: courseName } } },
            }),
            tx.libraryLoan.groupBy({
                by: ["bookId"],
                where: { ...inScope(scope), status: { in: [...BORROWED_AT_LEAST_ONCE] } },
                _count: { _all: true },
            }),
        ]);
        const courses = await tx.course.findMany({
            where: scope === null ? {} : { id: scope },
            orderBy: { createdAt: "asc" },
            select: { id: true, name: true, status: true, settings: true, librarySettings: { select: { maxLoanDays: true } } },
        });

        const outHere = new Map<string, number>();
        for (const loan of activeLoans) outHere.set(loan.bookId, (outHere.get(loan.bookId) ?? 0) + 1);
        const timesBorrowed = new Map(borrowCounts.map((r) => [r.bookId, r._count._all]));

        return {
            today: todayInDhaka(),
            books: books.map(({ courses: links, ...b }) => {
                const out = outByBook.get(b.id) ?? 0;
                return {
                    ...b,
                    ...copyCounts(b.totalCopies, out),
                    outElsewhere: out - (outHere.get(b.id) ?? 0),
                    timesBorrowed: timesBorrowed.get(b.id) ?? 0,
                    // Which other courses share a book is the central page's business.
                    courseIds: scope === null ? links.map((l) => l.courseId) : [scope],
                };
            }),
            activeLoans,
            pendingExtensions,
            courses: courses.map((c) => ({
                id: c.id,
                name: c.name,
                active: c.status === "ACTIVE" || c.status === "TRIAL",
                enabled: isFeatureEnabled(c.settings, LIBRARY_FEATURE),
                emailEnabled: isFeatureEnabled(c.settings, "email_notifications"),
                maxLoanDays: c.librarySettings?.maxLoanDays ?? DEFAULT_MAX_LOAN_DAYS,
            })),
        };
    });
}

export async function getLoanHistory(
    scope: LibraryScope,
    filter: { status?: string | null; q?: string | null; courseId?: string | null }
) {
    return withCourseContext(ctx(scope), async (tx) => {
        const q = filter.q?.trim();
        // The central page may narrow to one course; a course page is always its own.
        const course = inScope(scope ?? (filter.courseId || null));
        const loans = await tx.libraryLoan.findMany({
            where: {
                ...course,
                ...(filter.status && filter.status !== "ALL" ? { status: filter.status } : {}),
                ...(q
                    ? {
                          OR: [
                              { studentRoll: { contains: q, mode: "insensitive" } },
                              { studentName: { contains: q, mode: "insensitive" } },
                              { studentBatchName: { contains: q, mode: "insensitive" } },
                              { book: { title: { contains: q, mode: "insensitive" } } },
                          ],
                      }
                    : {}),
            },
            orderBy: { requestedAt: "desc" },
            take: 2000,
            include: { book: { select: { title: true, author: true } }, course: courseName, extensions: { orderBy: { requestedAt: "asc" } } },
        });

        // Per-student totals (books actually taken home).
        const perStudent = await tx.libraryLoan.groupBy({
            by: ["courseId", "studentUid", "studentRoll", "studentName", "studentBatchName"],
            where: { ...course, status: { in: [...BORROWED_AT_LEAST_ONCE] } },
            _count: { _all: true },
        });
        const courses = await tx.course.findMany({
            where: { id: { in: [...new Set(perStudent.map((s) => s.courseId))] } },
            select: { id: true, name: true },
        });
        const nameOf = new Map(courses.map((c) => [c.id, c.name]));

        return {
            today: todayInDhaka(),
            loans,
            students: perStudent
                .map((s) => ({
                    studentUid: s.studentUid,
                    courseName: nameOf.get(s.courseId) ?? "",
                    roll: s.studentRoll,
                    name: s.studentName,
                    batchName: s.studentBatchName,
                    count: s._count._all,
                }))
                .sort((a, b) => b.count - a.count),
        };
    });
}

// ---- books (the central library only: a course uses its books, it doesn't edit them)

export interface BookInput {
    title?: unknown;
    author?: unknown;
    category?: unknown;
    description?: unknown;
    coverUrl?: unknown;
    totalCopies?: unknown;
    isArchived?: unknown;
    courseIds?: unknown;
}

export const COVER_DIR = "library-covers";

function cleanCoverUrl(value: unknown): string | null {
    if (value === null || value === "") return null;
    if (typeof value !== "string") return null;
    // Only covers uploaded through the library's own cover route.
    insist(value.startsWith(`/api/uploads/${COVER_DIR}/`) && !value.includes(".."), "কভার ছবির লিংক সঠিক নয়।");
    return value;
}

/** The chosen course ids, checked to exist. */
async function cleanCourseIds(tx: Tx, value: unknown): Promise<string[]> {
    insist(Array.isArray(value) && value.every((v) => typeof v === "string"), "কোন কোর্সে দেখাবে সেটা বেছে নিন।");
    const ids = [...new Set(value as string[])];
    const found = await tx.course.count({ where: { id: { in: ids } } });
    insist(found === ids.length, "কোর্সটি পাওয়া যায়নি।");
    return ids;
}

/** An existing book with the same title + author, other than `exceptId`. */
async function findSameBook(tx: Tx, title: string, author: string | null, exceptId?: string) {
    const books = await tx.libraryBook.findMany({ select: { id: true, title: true, author: true } });
    const key = bookKey(title, author);
    return books.find((b) => b.id !== exceptId && bookKey(b.title, b.author) === key) ?? null;
}

const SAME_BOOK = "এই নাম ও লেখকের বই আগেই আছে। নতুন করে যোগ না করে সেটির কপি বা কোর্স বদলান।";

export async function createBook(actor: JWTPayload, input: BookInput) {
    const title = cleanText(input.title, 200);
    insist(title, "বইয়ের নাম দিন।");
    const copies = validateTotalCopies(input.totalCopies, 0);
    insist(copies.ok, copies.ok ? "" : copies.error);
    const author = cleanText(input.author, 200);
    return withCourseContext(ctx(null), async (tx) => {
        const courseIds = await cleanCourseIds(tx, input.courseIds);
        insist(!(await findSameBook(tx, title, author)), SAME_BOOK, 409);
        return tx.libraryBook.create({
            data: {
                title,
                author,
                category: cleanText(input.category, 100),
                description: cleanText(input.description, 2000),
                coverUrl: cleanCoverUrl(input.coverUrl),
                totalCopies: input.totalCopies as number,
                createdBy: actor.id,
                createdByName: actorName(actor),
                courses: { create: courseIds.map((courseId) => ({ courseId })) },
            },
        });
    });
}

export async function updateBook(bookId: unknown, input: BookInput) {
    insist(typeof bookId === "string" && bookId, "বইটি পাওয়া যায়নি।", 404);
    return withCourseContext(ctx(null), async (tx) => {
        await lockBook(tx, bookId as string);
        const book = await tx.libraryBook.findUnique({ where: { id: bookId as string }, include: { courses: true } });
        insist(book, "বইটি পাওয়া যায়নি।", 404);

        const data: Prisma.LibraryBookUpdateInput = {};
        if (input.title !== undefined) {
            const title = cleanText(input.title, 200);
            insist(title, "বইয়ের নাম দিন।");
            data.title = title;
        }
        if (input.author !== undefined) data.author = cleanText(input.author, 200);
        const title = (data.title as string | undefined) ?? book.title;
        const author = input.author !== undefined ? (data.author as string | null) : book.author;
        if (bookKey(title, author) !== bookKey(book.title, book.author)) {
            insist(!(await findSameBook(tx, title, author, book.id)), SAME_BOOK, 409);
        }
        if (input.category !== undefined) data.category = cleanText(input.category, 100);
        if (input.description !== undefined) data.description = cleanText(input.description, 2000);
        if (input.coverUrl !== undefined) data.coverUrl = cleanCoverUrl(input.coverUrl);

        const out = (await activeCountByBook(tx, null, [book.id])).get(book.id) ?? 0;
        if (input.totalCopies !== undefined) {
            const check = validateTotalCopies(input.totalCopies, out);
            insist(check.ok, check.ok ? "" : check.error);
            data.totalCopies = input.totalCopies as number;
        }
        if (input.isArchived !== undefined) {
            const archive = input.isArchived === true;
            insist(!archive || out === 0, `এই বইয়ের ${out} কপি এখনো বাইরে বা অপেক্ষমাণ — সব ফেরত আসার পর archive করুন।`, 409);
            data.isArchived = archive;
        }
        if (input.courseIds !== undefined) {
            const wanted = await cleanCourseIds(tx, input.courseIds);
            const removed = book.courses.map((c) => c.courseId).filter((id) => !wanted.includes(id));
            const busy = await tx.libraryLoan.findFirst({
                where: { bookId: book.id, courseId: { in: removed }, status: { in: [...ACTIVE_LOAN_STATUSES] } },
                select: { course: { select: { name: true } } },
            });
            insist(!busy, `"${busy?.course.name}" কোর্সের একজনের কাছে বা রিকোয়েস্টে বইটি আছে। ফেরত আসার পর কোর্সটি বাদ দিন।`, 409);
            await tx.libraryBookCourse.deleteMany({ where: { bookId: book.id, courseId: { in: removed } } });
            await tx.libraryBookCourse.createMany({
                data: wanted.map((courseId) => ({ bookId: book.id, courseId })),
                skipDuplicates: true,
            });
        }
        return tx.libraryBook.update({ where: { id: book.id }, data });
    }, LOCKING_TX);
}

/** Puts every book on the shelf into one course too (a newly opened course). */
export async function addAllBooksToCourse(courseId: unknown) {
    return withCourseContext(ctx(null), async (tx) => {
        const [id] = await cleanCourseIds(tx, [courseId]);
        const books = await tx.libraryBook.findMany({
            where: { isArchived: false, courses: { none: { courseId: id } } },
            select: { id: true },
        });
        const { count } = await tx.libraryBookCourse.createMany({
            data: books.map((b) => ({ bookId: b.id, courseId: id })),
            skipDuplicates: true,
        });
        return { added: count };
    });
}

/**
 * Adds many books at once from an uploaded Excel/CSV (parsed in the browser).
 * Everything is re-validated here and saved in one transaction: either every
 * row goes in or none does. A book that already exists (same title + author,
 * case-insensitive) gets the file's copies added to its total; an archived
 * match is brought back to the shelf. Every book in the file is also shown in
 * the chosen courses.
 */
export async function bulkImportBooks(actor: JWTPayload, rawRows: unknown, rawCourseIds: unknown) {
    insist(Array.isArray(rawRows) && rawRows.length > 0, "ফাইলে কোনো বই পাওয়া যায়নি।");
    insist(rawRows.length <= BULK_MAX_ROWS, `একবারে সর্বোচ্চ ${BULK_MAX_ROWS}টি সারি আপলোড করা যাবে।`);

    const { rows, errors } = validateBulkRows(rawRows as (BulkRowInput & { line?: number })[]);
    insist(
        errors.length === 0,
        errors
            .slice(0, 5)
            .map((e) => `সারি ${e.line}: ${e.error}`)
            .join(" ") + (errors.length > 5 ? ` (আরও ${errors.length - 5}টি ভুল)` : "")
    );
    insist(rows.length > 0, "ফাইলে কোনো বই পাওয়া যায়নি।");

    return withCourseContext(
        ctx(null),
        async (tx) => {
            const courseIds = await cleanCourseIds(tx, rawCourseIds);
            const existing = await tx.libraryBook.findMany({
                select: { id: true, title: true, author: true, category: true, description: true, isArchived: true },
                // Prefer a book on the shelf over an archived one with the same name.
                orderBy: [{ isArchived: "desc" }, { createdAt: "asc" }],
            });
            const byKey = new Map(existing.map((b) => [bookKey(b.title, b.author), b]));

            let updated = 0;
            let copiesAdded = 0;
            const bookIds: string[] = [];
            const toCreate: Prisma.LibraryBookCreateManyInput[] = [];

            for (const row of rows) {
                copiesAdded += row.copies;
                const match = byKey.get(bookKey(row.title, row.author));
                if (match) {
                    updated++;
                    bookIds.push(match.id);
                    await tx.libraryBook.update({
                        where: { id: match.id },
                        data: {
                            totalCopies: { increment: row.copies },
                            isArchived: false,
                            ...(!match.category && row.category ? { category: row.category } : {}),
                            ...(!match.description && row.description ? { description: row.description } : {}),
                        },
                    });
                } else {
                    const id = randomUUID();
                    bookIds.push(id);
                    toCreate.push({
                        id,
                        title: row.title,
                        author: row.author || null,
                        category: row.category || null,
                        description: row.description || null,
                        totalCopies: row.copies,
                        createdBy: actor.id,
                        createdByName: actorName(actor),
                    });
                }
            }
            if (toCreate.length) await tx.libraryBook.createMany({ data: toCreate });
            await tx.libraryBookCourse.createMany({
                data: bookIds.flatMap((bookId) => courseIds.map((courseId) => ({ bookId, courseId }))),
                skipDuplicates: true,
            });

            return { created: toCreate.length, updated, copiesAdded };
        },
        { maxWait: 10_000, timeout: 60_000 }
    );
}

/** Deleting is allowed only for a book that was never requested (a typo). */
export async function deleteBook(bookId: unknown) {
    insist(typeof bookId === "string" && bookId, "বইটি পাওয়া যায়নি।", 404);
    return withCourseContext(ctx(null), async (tx) => {
        await lockBook(tx, bookId as string);
        const book = await tx.libraryBook.findUnique({ where: { id: bookId as string } });
        insist(book, "বইটি পাওয়া যায়নি।", 404);
        const loans = await tx.libraryLoan.count({ where: { bookId: book.id } });
        insist(loans === 0, "এই বইয়ের রেকর্ড আছে, তাই ডিলিট করা যাবে না — archive করুন।", 409);
        await tx.libraryBook.delete({ where: { id: book.id } });
        return book;
    }, LOCKING_TX);
}

// ---- loans

const ACTION_MESSAGES: Partial<Record<StaffLoanAction, (title: string, dueDate: string) => { heading: string; line: string }>> = {
    approve: (title, due) => ({
        heading: `বইয়ের রিকোয়েস্ট অ্যাপ্রুভ হয়েছে: ${title}`,
        line: `লাইব্রেরিতে এসে বইটি নিয়ে যান। ফেরতের শেষ তারিখ: ${due}`,
    }),
    reject: (title) => ({ heading: `বইয়ের রিকোয়েস্ট অ্যাপ্রুভ হয়নি: ${title}`, line: "চাইলে অন্য বইয়ের জন্য রিকোয়েস্ট পাঠাতে পারেন।" }),
    issue: (title, due) => ({ heading: `বই আপনাকে দেওয়া হয়েছে: ${title}`, line: `অনুগ্রহ করে ${due}-এর মধ্যে ফেরত দিন।` }),
    return: (title) => ({ heading: `বই ফেরত পাওয়া গেছে: ${title}`, line: "ধন্যবাদ! এখন চাইলে নতুন বই নিতে পারেন।" }),
    cancel: (title) => ({ heading: `বইয়ের রিকোয়েস্ট বাতিল হয়েছে: ${title}`, line: "নির্ধারিত সময়ে বই নিতে না আসায় রিকোয়েস্টটি বাতিল করা হয়েছে।" }),
    lost: (title) => ({ heading: `বই হারানো হিসেবে চিহ্নিত: ${title}`, line: "বিস্তারিত জানতে লাইব্রেরি দায়িত্বপ্রাপ্তের সাথে যোগাযোগ করুন।" }),
    damaged: (title) => ({ heading: `বই নষ্ট হিসেবে চিহ্নিত: ${title}`, line: "বিস্তারিত জানতে লাইব্রেরি দায়িত্বপ্রাপ্তের সাথে যোগাযোগ করুন।" }),
};

/** The course a loan or extension request belongs to, for the central page. */
export async function courseOfLoan(input: { loanId?: unknown; extensionId?: unknown }): Promise<string> {
    const { loanId, extensionId } = input;
    const row = await withCourseContext(ctx(null), async (tx) => {
        if (typeof extensionId === "string" && extensionId) {
            return tx.libraryExtension.findUnique({ where: { id: extensionId }, select: { courseId: true } });
        }
        if (typeof loanId === "string" && loanId) {
            return tx.libraryLoan.findUnique({ where: { id: loanId }, select: { courseId: true } });
        }
        return null;
    });
    insist(row, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
    return row.courseId;
}

export async function staffLoanAction(
    courseId: string,
    actor: JWTPayload,
    input: { loanId: unknown; action: unknown; note?: unknown; dueDate?: unknown }
) {
    insist(typeof input.loanId === "string" && input.loanId, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
    const action = input.action as StaffLoanAction;
    insist(STAFF_LOAN_ACTIONS.includes(action), "অজানা কাজ।");
    const note = cleanText(input.note, 500);
    const now = new Date();
    const who = actorName(actor);

    const result = await withCourseContext(ctx(courseId), async (tx) => {
        const found = await tx.libraryLoan.findFirst({ where: { id: input.loanId as string, courseId } });
        insist(found, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
        await lockBook(tx, found.bookId);
        // Re-read under the lock so two staff clicking at once can't both win.
        const loan = await tx.libraryLoan.findUniqueOrThrow({ where: { id: found.id }, include: { book: true } });

        const step = staffTransition(action, loan.status);
        insist(step.ok, step.ok ? "" : step.error, 409);

        const data: Prisma.LibraryLoanUpdateInput = { status: step.to, studentUpdateAt: now };
        if (note) data.reviewNote = note;

        if (action === "approve" || action === "reject") {
            data.decidedAt = now;
            data.decidedByName = who;
        }
        if (action === "issue") {
            if (!loan.decidedAt) {
                data.decidedAt = now;
                data.decidedByName = who;
            }
            data.issuedAt = now;
            data.issuedByName = who;
            const due = input.dueDate;
            if (due !== undefined && due !== null && due !== "") {
                insist(isValidDateString(due), "ফেরতের তারিখ সঠিক নয়।");
                const dueStr = due as string;
                insist(dueStr >= todayInDhaka(), "ফেরতের তারিখ আজকের আগে হতে পারবে না।");
                data.dueDate = dueStr;
                data.reminderSentFor = null;
                data.overdueNotifiedOn = null;
            }
        }
        if (action === "return") {
            data.returnedAt = now;
            data.returnedByName = who;
        }
        if (action === "cancel" || action === "lost" || action === "damaged") {
            data.closedAt = now;
            data.closedByName = who;
            if (action === "damaged" && loan.status === "BORROWED") {
                // Came back, but not usable — it was still returned.
                data.returnedAt = now;
                data.returnedByName = who;
            }
        }

        if (removesCopy(action)) {
            insist(loan.book.totalCopies > 0, "এই বইয়ের মোট কপি ইতিমধ্যে ০।", 409);
            await tx.libraryBook.update({ where: { id: loan.bookId }, data: { totalCopies: { decrement: 1 } } });
        }
        // Closing a loan closes any extension still waiting on it.
        if (action === "return" || action === "lost" || action === "damaged") {
            await tx.libraryExtension.updateMany({
                where: { loanId: loan.id, status: "PENDING" },
                data: { status: "CANCELLED", decidedAt: now, decidedByName: who },
            });
        }

        const updated = await tx.libraryLoan.update({ where: { id: loan.id }, data });
        return { updated, title: loan.book.title };
    }, LOCKING_TX);

    const message = ACTION_MESSAGES[action]?.(result.title, result.updated.dueDate);
    if (message) {
        notifyStudentOfLibraryUpdate({
            courseId,
            batchName: result.updated.studentBatchName,
            roll: result.updated.studentRoll,
            studentName: result.updated.studentName,
            heading: message.heading,
            lines: [message.line, note ? `মন্তব্য: ${note}` : null],
        });
    }
    return result.updated;
}

/** Staff move the return date of a loan that is still out. */
export async function staffSetDueDate(courseId: string, actor: JWTPayload, input: { loanId: unknown; dueDate: unknown }) {
    insist(typeof input.loanId === "string" && input.loanId, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
    insist(isValidDateString(input.dueDate), "ফেরতের তারিখ সঠিক নয়।");
    const dueDate = input.dueDate as string;
    const updated = await withCourseContext(ctx(courseId), async (tx) => {
        const loan = await tx.libraryLoan.findFirst({ where: { id: input.loanId as string, courseId }, include: { book: true } });
        insist(loan, "রিকোয়েস্ট পাওয়া যায়নি।", 404);
        insist((ACTIVE_LOAN_STATUSES as readonly string[]).includes(loan.status), "এই রিকোয়েস্টটি আর সক্রিয় নেই।", 409);
        insist(dueDate >= loan.startDate, "ফেরতের তারিখ শুরুর তারিখের আগে হতে পারবে না।");
        const row = await tx.libraryLoan.update({
            where: { id: loan.id },
            data: { dueDate, studentUpdateAt: new Date(), reminderSentFor: null, overdueNotifiedOn: null },
        });
        return { row, title: loan.book.title };
    });
    notifyStudentOfLibraryUpdate({
        courseId,
        batchName: updated.row.studentBatchName,
        roll: updated.row.studentRoll,
        studentName: updated.row.studentName,
        heading: `ফেরতের তারিখ বদলানো হয়েছে: ${updated.title}`,
        lines: [`নতুন ফেরতের তারিখ: ${dueDate}`, `বদলেছেন: ${actorName(actor)}`],
    });
    return updated.row;
}

export async function staffDecideExtension(
    courseId: string,
    actor: JWTPayload,
    input: { extensionId: unknown; approve: unknown; note?: unknown }
) {
    insist(typeof input.extensionId === "string" && input.extensionId, "আবেদন পাওয়া যায়নি।", 404);
    const approve = input.approve === true;
    const note = cleanText(input.note, 500);
    const now = new Date();
    const who = actorName(actor);

    const result = await withCourseContext(ctx(courseId), async (tx) => {
        const ext = await tx.libraryExtension.findFirst({
            where: { id: input.extensionId as string, courseId },
            include: { loan: { include: { book: true } } },
        });
        insist(ext, "আবেদন পাওয়া যায়নি।", 404);
        insist(ext.status === "PENDING", "এই আবেদনের সিদ্ধান্ত আগেই হয়ে গেছে।", 409);
        insist(!approve || ext.loan.status === "BORROWED", "বইটি আর স্টুডেন্টের কাছে নেই।", 409);

        await tx.libraryExtension.update({
            where: { id: ext.id },
            data: { status: approve ? "APPROVED" : "REJECTED", decidedAt: now, decidedByName: who, reviewNote: note },
        });
        const loan = await tx.libraryLoan.update({
            where: { id: ext.loanId },
            data: {
                studentUpdateAt: now,
                // A new date means a new reminder and a clean overdue slate.
                ...(approve ? { dueDate: ext.requestedDueDate, reminderSentFor: null, overdueNotifiedOn: null } : {}),
            },
        });
        return { loan, ext, title: ext.loan.book.title };
    });

    notifyStudentOfLibraryUpdate({
        courseId,
        batchName: result.loan.studentBatchName,
        roll: result.loan.studentRoll,
        studentName: result.loan.studentName,
        heading: approve ? `মেয়াদ বাড়ানো হয়েছে: ${result.title}` : `মেয়াদ বাড়ানোর আবেদন মঞ্জুর হয়নি: ${result.title}`,
        lines: [
            approve
                ? `নতুন ফেরতের তারিখ: ${result.ext.requestedDueDate}`
                : `আগের তারিখ (${result.ext.previousDueDate}) অনুযায়ী বই ফেরত দিন।`,
            note ? `মন্তব্য: ${note}` : null,
        ],
    });
    return result.loan;
}

// ---- settings

export async function updateSettings(courseId: string, input: { maxLoanDays: unknown }) {
    const check = validateMaxLoanDays(input.maxLoanDays);
    insist(check.ok, check.ok ? "" : check.error);
    const days = input.maxLoanDays as number;
    return withCourseContext(ctx(courseId), (tx) =>
        tx.librarySettings.upsert({
            where: { courseId },
            create: { courseId, maxLoanDays: days },
            update: { maxLoanDays: days },
        })
    );
}
