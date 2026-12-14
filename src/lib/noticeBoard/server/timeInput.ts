/**
 * Wall-clock (Dhaka) form input ⇄ stored instants, plus small pure helpers
 * shared by the event service and its tests.
 */
import { DAY_MS, dhakaDateKey, dhakaTime, effectiveEnd, fromDhaka, timePhase, type TimeRange } from "../time";
import type { NoticeScope, NoticeStatus } from "../types";
import { badRequest } from "./errors";
import { isValidDateKey } from "./recurrence";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTime(value: unknown): value is string {
    return typeof value === "string" && TIME_RE.test(value);
}

export interface TimeFields {
    startDate: string;
    startTime?: string | null;
    endDate?: string | null;
    endTime?: string | null;
}

/**
 * Converts form fields to the stored range.
 * - No startTime → all-day: startAt = Dhaka midnight of the first day, endAt =
 *   Dhaka midnight of the last day (null for a single day). endTime is ignored.
 * - Timed: endTime (on endDate, default startDate) gives endAt; no endTime →
 *   open end (null), which is only allowed on the same day.
 */
export function resolveTimeRange(f: TimeFields): TimeRange {
    if (!isValidDateKey(f.startDate)) throw badRequest("Invalid start date.");
    const startYear = Number(f.startDate.slice(0, 4));
    if (startYear < 2000 || startYear > 2100) throw badRequest("Invalid start date.");
    const endDate = f.endDate || null;
    if (endDate !== null && !isValidDateKey(endDate)) throw badRequest("Invalid end date.");
    if (endDate !== null && endDate < f.startDate) throw badRequest("End date can't be before the start date.");
    if (endDate !== null && Math.round((Date.parse(endDate) - Date.parse(f.startDate)) / DAY_MS) > 366) {
        throw badRequest("A program can't be longer than 366 days.");
    }

    const startTime = f.startTime || null;
    if (startTime === null) {
        return {
            startAt: fromDhaka(f.startDate),
            endAt: endDate && endDate > f.startDate ? fromDhaka(endDate) : null,
            allDay: true,
        };
    }

    if (!isValidTime(startTime)) throw badRequest("Invalid start time.");
    const startAt = fromDhaka(f.startDate, startTime);
    const endTime = f.endTime || null;
    if (endTime === null) {
        if (endDate && endDate > f.startDate) throw badRequest("Set an end time for a program that runs over several days.");
        return { startAt, endAt: null, allDay: false };
    }
    if (!isValidTime(endTime)) throw badRequest("Invalid end time.");
    const endAt = fromDhaka(endDate ?? f.startDate, endTime);
    if (endAt.getTime() < startAt.getTime()) throw badRequest("End time can't be before the start time.");
    return { startAt, endAt: endAt.getTime() === startAt.getTime() ? null : endAt, allDay: false };
}

/** The form fields that reproduce a stored range (inverse of resolveTimeRange). */
export function timeFieldsOf(range: TimeRange): Required<TimeFields> {
    if (range.allDay) {
        return {
            startDate: dhakaDateKey(range.startAt),
            startTime: null,
            endDate: range.endAt ? dhakaDateKey(range.endAt) : null,
            endTime: null,
        };
    }
    return {
        startDate: dhakaDateKey(range.startAt),
        startTime: dhakaTime(range.startAt),
        endDate: range.endAt ? dhakaDateKey(range.endAt) : null,
        endTime: range.endAt ? dhakaTime(range.endAt) : null,
    };
}

export function sameRange(a: TimeRange, b: TimeRange): boolean {
    return (
        a.allDay === b.allDay &&
        a.startAt.getTime() === b.startAt.getTime() &&
        (a.endAt?.getTime() ?? null) === (b.endAt?.getTime() ?? null)
    );
}

/** Half-open [start, effectiveEnd) of a stored range. */
export function rangeBounds(range: TimeRange): { start: Date; end: Date } {
    const start = range.allDay ? fromDhaka(dhakaDateKey(range.startAt)) : range.startAt;
    return { start, end: effectiveEnd(range) };
}

export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
    const x = rangeBounds(a);
    const y = rangeBounds(b);
    return x.start < y.end && y.start < x.end;
}

/** { field: { from, to } } for every field whose JSON value changed. */
export function diffFields(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
    const out: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of Object.keys(after)) {
        const from = before[key] ?? null;
        const to = after[key] ?? null;
        if (JSON.stringify(from) !== JSON.stringify(to)) out[key] = { from, to };
    }
    return out;
}

// ── Scope (list filter) ──────────────────────────────────────────────────

export interface ScopedEvent extends TimeRange {
    status: string;
    pinned: boolean;
}

/** Which tab an event belongs to. Completed / cancelled events are always "finished". */
export function scopeOf(ev: ScopedEvent, now: Date = new Date()): Exclude<NoticeScope, "all"> {
    if ((ev.status as NoticeStatus) === "completed" || ev.status === "cancelled") return "finished";
    return timePhase(ev, now).phase;
}

export function matchesScope(ev: ScopedEvent, scope: NoticeScope, now: Date = new Date()): boolean {
    return scope === "all" || scopeOf(ev, now) === scope;
}

/** Pinned first, then startAt ascending (finished: newest first). */
export function sortForScope<T extends ScopedEvent>(events: T[], scope: NoticeScope): T[] {
    const dir = scope === "finished" ? -1 : 1;
    return [...events].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || dir * (a.startAt.getTime() - b.startAt.getTime()),
    );
}

/** Replace {batch} placeholders in a template title. */
export function fillBatchTitle(title: string, batchName: string): string {
    return title.replace(/\{batch\}/gi, batchName);
}
