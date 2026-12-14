/**
 * Recurrence expansion (pure). A series is materialized as one NoticeEvent per
 * occurrence; this returns the occurrence START dates ("YYYY-MM-DD", Dhaka).
 */
import type { RecurrenceInput } from "../types";
import { addDaysToKey, DAY_MS, weekdayOfKey } from "../time";
import { badRequest } from "./errors";

export const MAX_OCCURRENCES = 120;
export const MAX_SPAN_DAYS = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(key: unknown): key is string {
    if (typeof key !== "string" || !DATE_RE.test(key)) return false;
    const ms = Date.parse(`${key}T00:00:00Z`);
    return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === key;
}

/** Whole days from key a to key b (b - a). */
export function keyDayDiff(a: string, b: string): number {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

function daysInMonth(year: number, month1: number): number {
    return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Normalized rule as stored on NoticeSeries. */
export interface NormalizedRecurrence {
    frequency: "weekly" | "monthly";
    interval: number;
    weekdays: number[];
    monthDay: number | null;
    untilDate: string;
}

export function normalizeRecurrence(startDate: string, rec: RecurrenceInput): NormalizedRecurrence {
    if (!isValidDateKey(startDate)) throw badRequest("Invalid start date.");
    if (rec.frequency !== "weekly" && rec.frequency !== "monthly") throw badRequest("Invalid repeat type.");
    const interval = Number(rec.interval ?? 1);
    if (!Number.isInteger(interval) || interval < 1 || interval > (rec.frequency === "weekly" ? 52 : 12)) {
        throw badRequest("Invalid repeat interval.");
    }
    if (!isValidDateKey(rec.untilDate)) throw badRequest("Invalid repeat end date.");
    if (rec.untilDate < startDate) throw badRequest("The repeat end date can't be before the start date.");
    if (keyDayDiff(startDate, rec.untilDate) > MAX_SPAN_DAYS) {
        throw badRequest(`A repeat can run for at most ${MAX_SPAN_DAYS} days.`);
    }

    if (rec.frequency === "weekly") {
        const raw = rec.weekdays && rec.weekdays.length ? rec.weekdays : [weekdayOfKey(startDate)];
        if (raw.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw badRequest("Invalid weekday.");
        const weekdays = [...new Set(raw)].sort((a, b) => a - b);
        return { frequency: "weekly", interval, weekdays, monthDay: null, untilDate: rec.untilDate };
    }
    const monthDay = rec.monthDay ?? Number(startDate.slice(8, 10));
    if (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31) throw badRequest("Invalid day of the month.");
    return { frequency: "monthly", interval, weekdays: [], monthDay, untilDate: rec.untilDate };
}

/**
 * Occurrence start dates of a rule, from startDate through untilDate (inclusive).
 * Weekly: weeks are counted from the week (Sun–Sat) containing startDate; every
 * `interval`-th week, on the chosen weekdays. Monthly: every `interval`-th month
 * on monthDay, clamped to the month's length (31 → 28/29/30).
 * Throws 400 when the rule yields no dates or more than MAX_OCCURRENCES.
 */
export function expandRecurrence(startDate: string, rec: RecurrenceInput): string[] {
    const rule = normalizeRecurrence(startDate, rec);
    const out: string[] = [];

    if (rule.frequency === "weekly") {
        const weekStart = addDaysToKey(startDate, -weekdayOfKey(startDate));
        const days = new Set(rule.weekdays);
        for (let key = startDate; key <= rule.untilDate; key = addDaysToKey(key, 1)) {
            const week = Math.floor(keyDayDiff(weekStart, key) / 7);
            if (week % rule.interval === 0 && days.has(weekdayOfKey(key))) out.push(key);
            if (out.length > MAX_OCCURRENCES) break;
        }
    } else {
        const y0 = Number(startDate.slice(0, 4));
        const m0 = Number(startDate.slice(5, 7)) - 1;
        for (let k = 0; k <= 24; k += rule.interval) {
            const monthIndex = m0 + k;
            const year = y0 + Math.floor(monthIndex / 12);
            const month1 = (monthIndex % 12) + 1;
            const day = Math.min(rule.monthDay!, daysInMonth(year, month1));
            const key = `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            if (key > rule.untilDate) break;
            if (key >= startDate) out.push(key);
        }
    }

    if (out.length === 0) throw badRequest("No dates match this repeat rule.");
    if (out.length > MAX_OCCURRENCES) {
        throw badRequest(`A series can have at most ${MAX_OCCURRENCES} programs.`);
    }
    return out;
}
