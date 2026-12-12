import type { AttendanceSessionKind, AttendanceStatus } from '@prisma/client';

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'FIELD'] as const;

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
    PRESENT: 'Present',
    ABSENT: 'Absent',
    LATE: 'Late',
    EXCUSED: 'On Leave',
    FIELD: 'Field',
};

export const SESSION_KINDS = ['CLASS', 'PRACTICE'] as const;

export const SESSION_KIND_LABELS: Record<AttendanceSessionKind, string> = {
    CLASS: 'Class',
    PRACTICE: 'Practice',
};

export function isSessionKind(v: unknown): v is AttendanceSessionKind {
    return typeof v === 'string' && (SESSION_KINDS as readonly string[]).includes(v);
}

/** Course statuses that take a student off the roll call: they have left the batch. */
export const ROLL_CALL_EXCLUDED_STATUSES = ['Incomplete', 'Expelled'] as const;

/** Running and Completed students (and legacy rows with no status) are called; the rest are not. */
export function isInRollCall(courseStatus?: string | null): boolean {
    return !(ROLL_CALL_EXCLUDED_STATUSES as readonly string[]).includes(courseStatus ?? '');
}

/** The order correction dropdowns list statuses in, for students and reviewers alike. */
export const CORRECTION_APPROVAL_OPTIONS: readonly AttendanceStatus[] = ['LATE', 'PRESENT', 'EXCUSED', 'FIELD', 'ABSENT'];

/**
 * What a student may ask a day to be changed to: any status other than the
 * one already on the record.
 */
export function correctionOptions(current: AttendanceStatus): AttendanceStatus[] {
    // FIELD comes from the leave portal's Official leave; a reviewer may set it, a student may not ask for it.
    return CORRECTION_APPROVAL_OPTIONS.filter((s) => s !== current && s !== 'FIELD');
}

/**
 * What the reviewer's dropdown starts on: the status the student chose when
 * applying. The reviewer can still approve it as any other status.
 */
export function defaultApprovalStatus(r: { requestedStatus: AttendanceStatus }): AttendanceStatus {
    return r.requestedStatus;
}

/**
 * The status an approved correction actually put on the record. Approvals
 * made before the reviewer could choose have no approvedStatus and applied
 * what the student asked for.
 */
export function effectiveCorrectionStatus(r: {
    status: string;
    requestedStatus: AttendanceStatus;
    approvedStatus?: AttendanceStatus | null;
}): AttendanceStatus | null {
    if (r.status !== 'APPROVED') return null;
    return r.approvedStatus ?? r.requestedStatus;
}

export const CORRECTION_STATUS_LABELS = {
    PENDING: 'Pending',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
} as const;

/** Below this percentage a student shows up on the admin's follow-up list. */
export const LOW_ATTENDANCE_THRESHOLD = 75;

export interface AttendanceTally {
    present: number;
    absent: number;
    late: number;
    excused: number;
    /** Sessions spent on field work (Official leave in the leave portal). */
    field: number;
    /** Sessions that count towards the percentage (everything but EXCUSED / on leave). */
    counted: number;
    /** PRESENT + LATE + FIELD — a late student was still in the room, a field student was working. */
    attended: number;
    /** 0–100, rounded to one decimal. null when nothing counts yet. */
    percentage: number | null;
}

export function emptyTally(): AttendanceTally {
    return { present: 0, absent: 0, late: 0, excused: 0, field: 0, counted: 0, attended: 0, percentage: null };
}

/**
 * Turns a list of statuses into a percentage.
 *
 * Every session (Class or Practice) is one unit. FIELD counts as attended —
 * the student was out on official field work.
 *
 * LATE counts as attended — the student was in the class, and lateness is
 * tracked separately so it can still be acted on. EXCUSED (shown as "On Leave", pre-filled from approved leave requests) is
 * left out of both sides, so approved leave neither rewards nor punishes:
 * it simply isn't one of the classes the student is measured against.
 */
export function tally(statuses: AttendanceStatus[]): AttendanceTally {
    const t = emptyTally();
    for (const s of statuses) {
        if (s === 'PRESENT') t.present++;
        else if (s === 'ABSENT') t.absent++;
        else if (s === 'LATE') t.late++;
        else if (s === 'FIELD') t.field++;
        else t.excused++;
    }
    t.attended = t.present + t.late + t.field;
    t.counted = t.attended + t.absent;
    t.percentage = t.counted === 0 ? null : Math.round((t.attended / t.counted) * 1000) / 10;
    return t;
}

export function isLowAttendance(t: AttendanceTally, threshold = LOW_ATTENDANCE_THRESHOLD): boolean {
    return t.percentage !== null && t.percentage < threshold;
}

/** "YYYY-MM-DD" for a moment in Asia/Dhaka (UTC+6, no DST). */
export function dhakaDate(at: Date = new Date()): string {
    return new Date(at.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** "HH:mm" for a moment in Asia/Dhaka. */
export function dhakaTime(at: Date): string {
    return new Date(at.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(11, 16);
}

/** "YYYY-MM-DD" for today in Dhaka, the string form every date column here uses. */
export function today(): string {
    return dhakaDate();
}

export function isValidDate(value: unknown): value is string {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
