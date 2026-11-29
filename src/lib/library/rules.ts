/**
 * Book library — pure rules (no DB), shared by the API routes, the daily
 * reminder job and the UI.
 *
 * A copy is "out" from the moment a student asks for it until staff tick it
 * returned (or close the request). The dates a student picks are the borrowing
 * window; the end date is the return deadline. There is no calendar booking.
 */

export const LOAN_STATUSES = [
    "PENDING",
    "APPROVED",
    "BORROWED",
    "RETURNED",
    "REJECTED",
    "CANCELLED",
    "LOST",
    "DAMAGED",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

/** Statuses that hold a copy of the book. */
export const ACTIVE_LOAN_STATUSES: readonly LoanStatus[] = ["PENDING", "APPROVED", "BORROWED"];

export const EXTENSION_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

export const DEFAULT_MAX_LOAN_DAYS = 14;
export const MAX_LOAN_DAYS_LIMIT = 365;
/** How far ahead a student may set the pick-up (start) date. */
export const MAX_START_AHEAD_DAYS = 7;
export const MAX_COPIES = 1000;

export function isActiveStatus(status: string): boolean {
    return (ACTIVE_LOAN_STATUSES as readonly string[]).includes(status);
}

// ---------------------------------------------------------------- dates

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (YYYY-MM-DD) in Bangladesh, whatever the server clock's zone. */
export function todayInDhaka(now: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Dhaka",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(now);
}

export function isValidDateString(value: unknown): value is string {
    if (typeof value !== "string" || !DATE_RE.test(value)) return false;
    const [y, m, d] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toUtcDay(value: string): number {
    const [y, m, d] = value.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** b − a in whole days (both YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
    return toUtcDay(b) - toUtcDay(a);
}

export function addDays(date: string, days: number): string {
    const dt = new Date((toUtcDay(date) + days) * 86_400_000);
    return dt.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- availability

export interface CopyCounts {
    total: number;
    out: number;
    available: number;
}

export function copyCounts(totalCopies: number, activeLoans: number): CopyCounts {
    const total = Math.max(0, totalCopies);
    const out = Math.max(0, activeLoans);
    return { total, out, available: Math.max(0, total - out) };
}

// ---------------------------------------------------------------- validation

export type RuleResult = { ok: true } | { ok: false; error: string };
const ok: RuleResult = { ok: true };
const fail = (error: string): RuleResult => ({ ok: false, error });

/** The window a student picks when asking for a book. */
export function validateRequestWindow(input: {
    startDate: unknown;
    dueDate: unknown;
    maxLoanDays: number;
    today: string;
}): RuleResult {
    const { startDate, dueDate, maxLoanDays, today } = input;
    if (!isValidDateString(startDate)) return fail("কবে থেকে নেবেন সেই তারিখ দিন।");
    if (!isValidDateString(dueDate)) return fail("কবে ফেরত দেবেন সেই তারিখ দিন।");
    if (daysBetween(today, startDate) < 0) return fail("শুরুর তারিখ আজকের আগে হতে পারবে না।");
    if (daysBetween(today, startDate) > MAX_START_AHEAD_DAYS) {
        return fail(`শুরুর তারিখ আজ থেকে সর্বোচ্চ ${MAX_START_AHEAD_DAYS} দিনের মধ্যে হতে হবে।`);
    }
    const span = daysBetween(startDate, dueDate);
    if (span < 0) return fail("ফেরতের তারিখ শুরুর তারিখের আগে হতে পারবে না।");
    if (span > maxLoanDays) return fail(`সর্বোচ্চ ${maxLoanDays} দিনের জন্য বই নেওয়া যাবে।`);
    return ok;
}

/** A new return date a student asks for while holding the book. */
export function validateExtension(input: {
    currentDueDate: string;
    requestedDueDate: unknown;
    maxLoanDays: number;
    today: string;
}): RuleResult {
    const { currentDueDate, requestedDueDate, maxLoanDays, today } = input;
    if (!isValidDateString(requestedDueDate)) return fail("নতুন ফেরতের তারিখ দিন।");
    if (daysBetween(currentDueDate, requestedDueDate) <= 0) {
        return fail("নতুন তারিখ বর্তমান ফেরতের তারিখের পরে হতে হবে।");
    }
    if (daysBetween(today, requestedDueDate) > maxLoanDays) {
        return fail(`আজ থেকে সর্বোচ্চ ${maxLoanDays} দিন পর্যন্ত মেয়াদ বাড়ানো যাবে।`);
    }
    return ok;
}

/** Staff changing the number of copies of a book. */
export function validateTotalCopies(totalCopies: unknown, copiesOut: number): RuleResult {
    if (typeof totalCopies !== "number" || !Number.isInteger(totalCopies)) return fail("কপির সংখ্যা পূর্ণসংখ্যা হতে হবে।");
    if (totalCopies < 0 || totalCopies > MAX_COPIES) return fail(`কপির সংখ্যা ০ থেকে ${MAX_COPIES}-এর মধ্যে হতে হবে।`);
    if (totalCopies < copiesOut) {
        return fail(`এখন ${copiesOut} কপি বাইরে আছে বা অপেক্ষমাণ; এর চেয়ে কম করা যাবে না।`);
    }
    return ok;
}

export function validateMaxLoanDays(value: unknown): RuleResult {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_LOAN_DAYS_LIMIT) {
        return fail(`সর্বোচ্চ দিন ১ থেকে ${MAX_LOAN_DAYS_LIMIT}-এর মধ্যে হতে হবে।`);
    }
    return ok;
}

// ---------------------------------------------------------------- transitions

export type StaffLoanAction = "approve" | "reject" | "issue" | "return" | "cancel" | "lost" | "damaged";

const STAFF_TRANSITIONS: Record<StaffLoanAction, { from: LoanStatus[]; to: LoanStatus }> = {
    approve: { from: ["PENDING"], to: "APPROVED" },
    reject: { from: ["PENDING"], to: "REJECTED" },
    // A student may walk in the moment it's approved — or staff may hand it
    // over straight from a pending request at the desk.
    issue: { from: ["PENDING", "APPROVED"], to: "BORROWED" },
    return: { from: ["BORROWED"], to: "RETURNED" },
    cancel: { from: ["APPROVED"], to: "CANCELLED" },
    lost: { from: ["BORROWED"], to: "LOST" },
    damaged: { from: ["BORROWED", "RETURNED"], to: "DAMAGED" },
};

export const STAFF_LOAN_ACTIONS = Object.keys(STAFF_TRANSITIONS) as StaffLoanAction[];

export function staffTransition(
    action: StaffLoanAction,
    current: string
): { ok: true; to: LoanStatus } | { ok: false; error: string } {
    const rule = STAFF_TRANSITIONS[action];
    if (!rule) return { ok: false, error: "অজানা কাজ।" };
    if (!(rule.from as string[]).includes(current)) {
        return { ok: false, error: `এই রিকোয়েস্টটি এখন "${statusLabel(current)}" অবস্থায় আছে, তাই এটা করা যাবে না।` };
    }
    return { ok: true, to: rule.to };
}

/**
 * Whether marking a loan lost/damaged removes a copy from the shelf count.
 * A RETURNED book later found damaged also leaves the shelf.
 */
export function removesCopy(action: StaffLoanAction): boolean {
    return action === "lost" || action === "damaged";
}

// ---------------------------------------------------------------- display

export function isOverdue(loan: { status: string; dueDate: string }, today: string): boolean {
    return loan.status === "BORROWED" && daysBetween(loan.dueDate, today) > 0;
}

/** Positive: days left; 0: due today; negative: days overdue. */
export function daysLeft(dueDate: string, today: string): number {
    return daysBetween(today, dueDate);
}

const STATUS_LABELS: Record<string, string> = {
    PENDING: "অপেক্ষমাণ",
    APPROVED: "অ্যাপ্রুভড — বই নিতে আসুন",
    BORROWED: "আপনার কাছে",
    RETURNED: "ফেরত দেওয়া হয়েছে",
    REJECTED: "রিজেক্টেড",
    CANCELLED: "বাতিল",
    LOST: "হারানো",
    DAMAGED: "নষ্ট",
};

export function statusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
}

/** Statuses that count as "the book actually went home with a student". */
export const BORROWED_AT_LEAST_ONCE: readonly LoanStatus[] = ["BORROWED", "RETURNED", "LOST", "DAMAGED"];
