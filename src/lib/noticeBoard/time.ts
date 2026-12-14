/**
 * Notice board time rules. Pure functions only (shared by server and client).
 *
 * Bangladesh has no DST, so Asia/Dhaka is a fixed UTC+06:00. Every program is
 * stored as absolute instants (startAt / endAt, UTC). An all-day program
 * stores Dhaka midnight of its first day as startAt and Dhaka midnight of its
 * LAST day (inclusive) as endAt — so "1–15 Dec" is startAt=1 Dec 00:00,
 * endAt=15 Dec 00:00 Dhaka, and the program runs until the end of 15 Dec.
 */

export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of an instant, in Dhaka. */
export function dhakaDateKey(d: Date): string {
    return new Date(d.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** "HH:MM" (24h) of an instant, in Dhaka. */
export function dhakaTime(d: Date): string {
    return new Date(d.getTime() + DHAKA_OFFSET_MS).toISOString().slice(11, 16);
}

/** Instant for a Dhaka wall-clock date ("YYYY-MM-DD") and optional time ("HH:MM", default 00:00). */
export function fromDhaka(date: string, time?: string | null): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date: ${date}`);
    const t = time && /^\d{2}:\d{2}$/.test(time) ? time : "00:00";
    const ms = Date.parse(`${date}T${t}:00Z`);
    if (Number.isNaN(ms)) throw new Error(`Invalid date/time: ${date} ${time ?? ""}`);
    return new Date(ms - DHAKA_OFFSET_MS);
}

/** Dhaka midnight (as an instant) of the day containing `d`. */
export function dhakaStartOfDay(d: Date): Date {
    return fromDhaka(dhakaDateKey(d));
}

/** Whole Dhaka calendar days from `a`'s day to `b`'s day (b - a). */
export function dhakaDayDiff(a: Date, b: Date): number {
    return Math.round((dhakaStartOfDay(b).getTime() - dhakaStartOfDay(a).getTime()) / DAY_MS);
}

/** Add whole days to a "YYYY-MM-DD" key. */
export function addDaysToKey(key: string, days: number): string {
    return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Day of week (0=Sun … 6=Sat) of a "YYYY-MM-DD" key. */
export function weekdayOfKey(key: string): number {
    return new Date(`${key}T00:00:00Z`).getUTCDay();
}

export interface TimeRange {
    startAt: Date;
    endAt: Date | null;
    allDay: boolean;
}

/**
 * The instant the program is over. All-day: end of its last day (next Dhaka
 * midnight). Timed with no end: treated as one hour long.
 */
export function effectiveEnd({ startAt, endAt, allDay }: TimeRange): Date {
    if (allDay) {
        const last = endAt ?? startAt;
        return new Date(dhakaStartOfDay(last).getTime() + DAY_MS);
    }
    return endAt ?? new Date(startAt.getTime() + 60 * 60 * 1000);
}

export type TimePhase = "upcoming" | "ongoing" | "finished";

export interface PhaseInfo {
    phase: TimePhase;
    /** upcoming: Dhaka days until start (0 = today). */
    daysUntilStart: number | null;
    /** ongoing multi-day: Dhaka days left including today's end (0 = ends today). */
    daysLeft: number | null;
}

export function timePhase(range: TimeRange, now: Date = new Date()): PhaseInfo {
    const start = range.allDay ? dhakaStartOfDay(range.startAt) : range.startAt;
    const end = effectiveEnd(range);
    if (now < start) {
        return { phase: "upcoming", daysUntilStart: dhakaDayDiff(now, start), daysLeft: null };
    }
    if (now < end) {
        // Last instant that still belongs to the program, for the "days left" count.
        const lastMoment = new Date(end.getTime() - 1);
        return { phase: "ongoing", daysUntilStart: null, daysLeft: Math.max(0, dhakaDayDiff(now, lastMoment)) };
    }
    return { phase: "finished", daysUntilStart: null, daysLeft: null };
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
export function toBnDigits(value: string | number): string {
    return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

const BN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
const BN_WEEKDAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
export const BN_WEEKDAYS_SHORT = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];

/** "২০ ডিসেম্বর" (+ " ২০২৬" when withYear). */
export function bnDate(d: Date, withYear = false): string {
    const key = dhakaDateKey(d);
    const [y, m, day] = key.split("-").map(Number);
    return `${toBnDigits(day)} ${BN_MONTHS[m - 1]}${withYear ? ` ${toBnDigits(y)}` : ""}`;
}

export function bnWeekday(d: Date): string {
    return BN_WEEKDAYS[weekdayOfKey(dhakaDateKey(d))];
}

/** "সকাল ১০:০০" style 12h Bangla time, in Dhaka. */
export function bnTime(d: Date): string {
    const [h, m] = dhakaTime(d).split(":").map(Number);
    const period = h < 4 ? "রাত" : h < 12 ? "সকাল" : h < 15 ? "দুপুর" : h < 18 ? "বিকাল" : h < 20 ? "সন্ধ্যা" : "রাত";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${period} ${toBnDigits(h12)}:${toBnDigits(String(m).padStart(2, "0"))}`;
}

/** Human Bangla summary of a program's time, e.g. "১০ ডিসেম্বর – ১৭ ডিসেম্বর" or "২০ ডিসেম্বর, সকাল ১০:০০ – দুপুর ১:০০". */
export function bnRange({ startAt, endAt, allDay }: TimeRange): string {
    const sameDay = !endAt || dhakaDateKey(startAt) === dhakaDateKey(endAt);
    if (allDay) return sameDay ? bnDate(startAt) : `${bnDate(startAt)} – ${bnDate(endAt!)}`;
    if (!endAt) return `${bnDate(startAt)}, ${bnTime(startAt)}`;
    if (sameDay) return `${bnDate(startAt)}, ${bnTime(startAt)} – ${bnTime(endAt)}`;
    return `${bnDate(startAt)}, ${bnTime(startAt)} – ${bnDate(endAt)}, ${bnTime(endAt)}`;
}

/** Bangla status chip text for a phase. */
export function bnPhaseLabel(info: PhaseInfo): string {
    if (info.phase === "upcoming") {
        if (info.daysUntilStart === 0) return "আজ";
        if (info.daysUntilStart === 1) return "আগামীকাল";
        return `আর ${toBnDigits(info.daysUntilStart ?? 0)} দিন বাকি`;
    }
    if (info.phase === "ongoing") {
        if (!info.daysLeft) return "চলমান · আজ শেষ";
        return `চলমান · আর ${toBnDigits(info.daysLeft)} দিন`;
    }
    return "শেষ হয়েছে";
}

// ── English formatting (the board UI is English; emails stay Bangla) ──────

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EN_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const EN_WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "20 Dec" (+ " 2026" when withYear), in Dhaka. */
export function enDate(d: Date, withYear = false): string {
    const [y, m, day] = dhakaDateKey(d).split("-").map(Number);
    return `${day} ${EN_MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

export function enWeekday(d: Date, short = false): string {
    const i = weekdayOfKey(dhakaDateKey(d));
    return short ? EN_WEEKDAYS_SHORT[i] : EN_WEEKDAYS[i];
}

/** "10:00 AM", in Dhaka. */
export function enTime(d: Date): string {
    const [h, m] = dhakaTime(d).split(":").map(Number);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "10 Dec – 17 Dec", "20 Dec, 10:00 AM – 1:00 PM", "20 Dec, 10:00 AM". */
export function enRange({ startAt, endAt, allDay }: TimeRange): string {
    const sameDay = !endAt || dhakaDateKey(startAt) === dhakaDateKey(endAt);
    if (allDay) return sameDay ? enDate(startAt) : `${enDate(startAt)} – ${enDate(endAt!)}`;
    if (!endAt) return `${enDate(startAt)}, ${enTime(startAt)}`;
    if (sameDay) return `${enDate(startAt)}, ${enTime(startAt)} – ${enTime(endAt)}`;
    return `${enDate(startAt)}, ${enTime(startAt)} – ${enDate(endAt)}, ${enTime(endAt)}`;
}

/** Status chip text: "Today", "Tomorrow", "In 5 days", "Ongoing · ends today", "Ongoing · 3 days left", "Ended". */
export function enPhaseLabel(info: PhaseInfo): string {
    if (info.phase === "upcoming") {
        if (info.daysUntilStart === 0) return "Today";
        if (info.daysUntilStart === 1) return "Tomorrow";
        return `In ${info.daysUntilStart ?? 0} days`;
    }
    if (info.phase === "ongoing") {
        if (!info.daysLeft) return "Ongoing · ends today";
        return `Ongoing · ${info.daysLeft} day${info.daysLeft === 1 ? "" : "s"} left`;
    }
    return "Ended";
}
