import type { AttendanceSessionKind, AttendanceStatus } from '@prisma/client';
import { SESSION_KIND_LABELS, emptyTally, tally, type AttendanceTally } from '@/lib/attendance';

/**
 * Pure, client-safe helpers for reading per-session attendance: the student
 * page, the admin report and the XLSX export all group and total sessions the
 * same way through these.
 *
 * A batch can hold any number of sessions a day (Class with a topic, Practice
 * with an optional label); every session is one unit of attendance.
 */

export interface SessionRef {
    date: string;
    /** ISO timestamp; ties on the same date are ordered by it. */
    takenAt: string | Date;
}

function takenMs(s: SessionRef): number {
    const t = s.takenAt instanceof Date ? s.takenAt.getTime() : Date.parse(s.takenAt);
    return Number.isFinite(t) ? t : 0;
}

/** Oldest first: by date, then by the time the roll call was taken. */
export function compareSessions(a: SessionRef, b: SessionRef): number {
    return a.date.localeCompare(b.date) || takenMs(a) - takenMs(b);
}

export interface DayGroup<T> {
    date: string;
    /** That day's sessions, oldest first. */
    sessions: T[];
    /** PRESENT + LATE + FIELD sessions that day. */
    attended: number;
    /** Sessions that count (everything but EXCUSED). */
    counted: number;
}

/** Groups sessions by day, newest day first, each day's sessions in the order they were taken. */
export function groupByDay<T extends SessionRef & { status: AttendanceStatus }>(entries: T[]): DayGroup<T>[] {
    const byDate = new Map<string, T[]>();
    for (const e of entries) {
        const list = byDate.get(e.date);
        if (list) list.push(e);
        else byDate.set(e.date, [e]);
    }
    return [...byDate.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, list]) => {
            const sessions = [...list].sort(compareSessions);
            const t = tally(sessions.map((s) => s.status));
            return { date, sessions, attended: t.attended, counted: t.counted };
        });
}

/** The topic a session is reported under: its subject, trimmed; Practice without a label falls under "Practice". */
export function topicKey(kind: AttendanceSessionKind, subject: string | null | undefined): string {
    const s = (subject ?? '').trim().replace(/\s+/g, ' ');
    if (s) return s;
    return kind === 'PRACTICE' ? SESSION_KIND_LABELS.PRACTICE : '(বিষয় নেই)';
}

export interface TopicRow {
    kind: AttendanceSessionKind;
    topic: string;
    /** Distinct sessions under this topic. */
    sessions: number;
    tally: AttendanceTally;
}

/**
 * Topic-wise totals. Each item is one student's record for one session;
 * `sessionId` lets several students' records of the same session count it once.
 * Class topics first (alphabetical), then Practice.
 */
export function topicSummary(
    items: { sessionId: string; kind: AttendanceSessionKind; subject: string; status: AttendanceStatus }[]
): TopicRow[] {
    const groups = new Map<string, { kind: AttendanceSessionKind; topic: string; ids: Set<string>; statuses: AttendanceStatus[] }>();
    for (const it of items) {
        const topic = topicKey(it.kind, it.subject);
        const key = `${it.kind}::${topic.toLowerCase()}`;
        let g = groups.get(key);
        if (!g) {
            g = { kind: it.kind, topic, ids: new Set(), statuses: [] };
            groups.set(key, g);
        }
        g.ids.add(it.sessionId);
        g.statuses.push(it.status);
    }
    return [...groups.values()]
        .map((g) => ({ kind: g.kind, topic: g.topic, sessions: g.ids.size, tally: tally(g.statuses) }))
        .sort(
            (a, b) =>
                (a.kind === b.kind ? 0 : a.kind === 'CLASS' ? -1 : 1) ||
                a.topic.localeCompare(b.topic, undefined, { numeric: true })
        );
}

/** Class vs Practice tallies. */
export function kindSplit(
    items: { kind: AttendanceSessionKind; status: AttendanceStatus }[]
): Record<AttendanceSessionKind, AttendanceTally> {
    const statuses: Record<AttendanceSessionKind, AttendanceStatus[]> = { CLASS: [], PRACTICE: [] };
    for (const it of items) statuses[it.kind].push(it.status);
    return { CLASS: tally(statuses.CLASS), PRACTICE: tally(statuses.PRACTICE) };
}

export function emptyKindSplit(): Record<AttendanceSessionKind, AttendanceTally> {
    return { CLASS: emptyTally(), PRACTICE: emptyTally() };
}

export interface FieldTotals {
    trips: number;
    minutes: number;
}

/** Field Practical totals from leave-portal field trips. */
export function fieldTotals(trips: { minutes: number }[]): FieldTotals {
    return {
        trips: trips.length,
        minutes: trips.reduce((sum, t) => sum + (Number.isFinite(t.minutes) && t.minutes > 0 ? t.minutes : 0), 0),
    };
}

/** Field trips per student id. */
export function fieldTotalsByStudent(trips: { batchStudentId: string; minutes: number }[]): Map<string, FieldTotals> {
    const out = new Map<string, FieldTotals>();
    for (const t of trips) {
        const cur = out.get(t.batchStudentId) ?? { trips: 0, minutes: 0 };
        cur.trips++;
        cur.minutes += Number.isFinite(t.minutes) && t.minutes > 0 ? t.minutes : 0;
        out.set(t.batchStudentId, cur);
    }
    return out;
}

/** "2h 05m" / "45m". */
export function formatMinutes(minutes: number): string {
    const m = Math.max(0, Math.round(minutes));
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return h ? `${h}h ${String(rest).padStart(2, '0')}m` : `${rest}m`;
}

/** "Class: Excel basics · 10:30" — how a session is named in lists and emails. */
export function sessionLabel(s: { kind: AttendanceSessionKind; subject?: string | null; time?: string | null }): string {
    const subject = (s.subject ?? '').trim();
    const head = subject ? `${SESSION_KIND_LABELS[s.kind]}: ${subject}` : SESSION_KIND_LABELS[s.kind];
    return s.time ? `${head} · ${s.time}` : head;
}

/** Bangla digits for "৩/৪ সেশন" style counters. */
export function bnDigits(n: number | string): string {
    return String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}
