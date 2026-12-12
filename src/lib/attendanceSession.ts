import { z } from 'zod';
import type { AttendanceSessionKind, AttendanceStatus } from '@prisma/client';
import { ATTENDANCE_STATUSES, SESSION_KINDS, isValidDate } from '@/lib/attendance';

/**
 * Pure helpers for per-session roll calls (Class / Practice), shared by the
 * sessions API and the teacher's roll-call page.
 */

const recordSchema = z.object({
    studentId: z.string().min(1),
    status: z.enum(ATTENDANCE_STATUSES),
    note: z.string().max(200).default(''),
});

/**
 * The teacher signs every write with their own password. `password` is
 * accepted as an alias of `teacherPassword` (the plan's name for it).
 */
function withPasswordAlias(v: unknown): unknown {
    if (v && typeof v === 'object' && !('teacherPassword' in v) && 'password' in v) {
        const { password, ...rest } = v as Record<string, unknown>;
        return { ...rest, teacherPassword: password };
    }
    return v;
}

export const createSessionSchema = z.preprocess(
    withPasswordAlias,
    z.object({
        batchName: z.string().min(1),
        date: z.string().refine(isValidDate, 'date must be YYYY-MM-DD'),
        kind: z.enum(SESSION_KINDS).default('CLASS'),
        subject: z.string().max(120).default(''),
        note: z.string().max(500).default(''),
        teacherId: z.string().min(1, 'শিক্ষক বেছে নিন।'),
        teacherPassword: z.string().min(1, 'শিক্ষকের পাসওয়ার্ড দিন।'),
        records: z.array(recordSchema).min(1, 'at least one student is required'),
    })
);

export const updateSessionSchema = z.preprocess(
    withPasswordAlias,
    z.object({
        id: z.string().min(1),
        kind: z.enum(SESSION_KINDS).optional(),
        subject: z.string().max(120).optional(),
        note: z.string().max(500).optional(),
        teacherId: z.string().min(1, 'শিক্ষক বেছে নিন।'),
        teacherPassword: z.string().min(1, 'শিক্ষকের পাসওয়ার্ড দিন।'),
        records: z.array(recordSchema).min(1, 'at least one student is required').optional(),
    })
);

export type CreateSessionInput = z.infer<typeof createSessionSchema>;
export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;

/** A real calendar day, e.g. rejects 2026-02-30. */
export function isRealDate(date: string): boolean {
    if (!isValidDate(date)) return false;
    const d = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

/**
 * Business rules on top of the schema. Returns a user-facing (Bangla) error,
 * or null when the session may be saved. `today` is the Dhaka date.
 */
export function sessionRuleError(
    input: { date?: string; kind: AttendanceSessionKind; subject: string },
    today: string
): string | null {
    if (input.date !== undefined) {
        if (!isRealDate(input.date)) return 'তারিখ সঠিক নয়।';
        // "YYYY-MM-DD" compares correctly as a string.
        if (input.date > today) return 'আগামী দিনের অ্যাটেনডেন্স নেওয়া যায় না।';
    }
    if (input.kind === 'CLASS' && !input.subject.trim()) return 'ক্লাসের টপিক / বিষয় লিখুন।';
    return null;
}

/** Each student id once; the last mark wins when a request repeats a student. */
export function dedupeRecords<T extends { studentId: string }>(records: T[]): T[] {
    const byId = new Map<string, T>();
    for (const r of records) byId.set(r.studentId, r);
    return [...byId.values()];
}

export type StatusCounts = Record<AttendanceStatus, number>;

export function emptyCounts(): StatusCounts {
    return { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, FIELD: 0 };
}

export function countStatuses(records: { status: AttendanceStatus }[]): StatusCounts {
    const c = emptyCounts();
    for (const r of records) c[r.status]++;
    return c;
}

/**
 * Starting marks for a new roll call: everyone PRESENT, except students the
 * leave feed reports as away (On Leave / Field).
 */
export function prefillMarks(
    studentIds: string[],
    away: ReadonlyMap<string, AttendanceStatus>
): Record<string, AttendanceStatus> {
    return Object.fromEntries(studentIds.map((id) => [id, away.get(id) ?? 'PRESENT']));
}

/** Distinct non-empty subjects, most recent first (input already newest first), case-insensitive. */
export function distinctSubjects(subjects: string[], limit = 15): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of subjects) {
        const s = raw.trim();
        const key = s.toLowerCase();
        if (!s || seen.has(key)) continue;
        seen.add(key);
        out.push(s);
        if (out.length >= limit) break;
    }
    return out;
}

/**
 * The moment used to ask the leave feed who is away for a roll call on
 * `date`: now when it is today, otherwise midday (Dhaka) of that day.
 */
export function presenceMoment(date: string, today: string, now: Date = new Date()): Date {
    if (date === today) return now;
    // 12:00 Asia/Dhaka = 06:00 UTC.
    return new Date(`${date}T06:00:00Z`);
}
