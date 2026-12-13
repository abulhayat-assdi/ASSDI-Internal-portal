/** Client-side preview of how many occurrences a recurrence rule produces (mirrors the server's rule closely enough for a preview). */

import { DAY_MS, weekdayOfKey } from "@/lib/noticeBoard/time";

export const MAX_OCCURRENCES = 120;
export const MAX_RECURRENCE_DAYS = 366;

const dayNum = (key: string) => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
const keyOfDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export const isDateKey = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function daysBetween(a: string, b: string): number {
    return dayNum(b) - dayNum(a);
}

export interface RecurrenceRule {
    frequency: "weekly" | "monthly";
    interval: number;
    weekdays: number[];
    monthDay: number;
}

/** Occurrence date keys from startDate to untilDate inclusive (stops at limit+1 so callers can detect overflow). */
export function recurrenceDates(startDate: string, untilDate: string, rule: RecurrenceRule, limit = MAX_OCCURRENCES): string[] {
    if (!isDateKey(startDate) || !isDateKey(untilDate) || untilDate < startDate) return [];
    const interval = Math.max(1, Math.floor(rule.interval || 1));
    const out: string[] = [];
    const start = dayNum(startDate);
    const end = dayNum(untilDate);
    if (rule.frequency === "weekly") {
        const weekdays = rule.weekdays.length ? rule.weekdays : [weekdayOfKey(startDate)];
        const anchor = start - weekdayOfKey(startDate); // Sunday of the start week
        for (let d = start; d <= end && out.length <= limit; d++) {
            const week = Math.floor((d - anchor) / 7);
            if (week % interval !== 0) continue;
            const key = keyOfDay(d);
            if (weekdays.includes(weekdayOfKey(key))) out.push(key);
        }
        return out;
    }
    const [y, m] = startDate.split("-").map(Number);
    const day = rule.monthDay || Number(startDate.slice(8, 10));
    for (let k = 0; out.length <= limit; k += interval) {
        const first = new Date(Date.UTC(y, m - 1 + k, 1));
        const firstKey = first.toISOString().slice(0, 10);
        if (firstKey > untilDate) break;
        const candidate = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day));
        if (candidate.getUTCMonth() !== first.getUTCMonth()) continue; // month has no such day
        const key = candidate.toISOString().slice(0, 10);
        if (key >= startDate && key <= untilDate) out.push(key);
    }
    return out;
}
