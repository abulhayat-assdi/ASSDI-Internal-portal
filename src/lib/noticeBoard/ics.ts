/**
 * Minimal RFC 5545 (.ics) builder for one notice board program. Pure — used by
 * the /events/:id/ics download and by the notice board emails.
 *
 * - All-day programs use VALUE=DATE; DTEND is the day AFTER the last day (in Dhaka),
 *   as the RFC requires (DTEND is exclusive).
 * - Timed programs use UTC ("Z") instants; a timed program with no end is one hour long.
 * - Lines end with CRLF and are folded at 75 octets (UTF-8 aware, never splitting a character).
 */
import { addDaysToKey, dhakaDateKey, effectiveEnd } from "./time";

export type IcsMethod = "REQUEST" | "CANCEL" | "PUBLISH";

export interface IcsEventInput {
    /** Globally unique and stable per program, e.g. "<eventId>@<host>". */
    uid: string;
    /** Bump on every time change so calendar apps replace the old entry. */
    sequence: number;
    method: IcsMethod;
    title: string;
    /** Plain text (use htmlToPlainText for rich descriptions). */
    description?: string | null;
    location?: string | null;
    url?: string | null;
    startAt: Date;
    endAt: Date | null;
    allDay: boolean;
    organizerName?: string | null;
    /** Optional organizer mailbox; defaults to noreply@<uid host>. */
    organizerEmail?: string | null;
    /** DTSTAMP; defaults to now (pass a fixed value in tests). */
    now?: Date;
}

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeIcsText(value: string): string {
    return value
        .replace(/\\/g, "\\\\")
        .replace(/;/g, "\\;")
        .replace(/,/g, "\\,")
        .replace(/\r\n|\r|\n/g, "\\n");
}

/** Fold one content line at 75 octets; continuation lines start with a single space. */
export function foldIcsLine(line: string): string {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= 75) return line;
    const parts: string[] = [];
    let current = "";
    let currentBytes = 0;
    // The first line may hold 75 octets; continuation lines hold 74 + the leading space.
    let limit = 75;
    for (const ch of line) {
        const size = encoder.encode(ch).length;
        if (currentBytes + size > limit) {
            parts.push(current);
            current = "";
            currentBytes = 0;
            limit = 74;
        }
        current += ch;
        currentBytes += size;
    }
    parts.push(current);
    return parts.join("\r\n ");
}

function utcStamp(d: Date): string {
    return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function dateValue(key: string): string {
    return key.replace(/-/g, "");
}

/** Quote a parameter value (CN) — DQUOTE is not allowed inside, so it is dropped. */
function paramValue(value: string): string {
    const clean = value.replace(/["\r\n]/g, "");
    return /[;:,]/.test(clean) ? `"${clean}"` : clean;
}

/** Very small HTML → text conversion for DESCRIPTION / plain-text mail parts. */
export function htmlToPlainText(html: string | null | undefined): string {
    if (!html) return "";
    return html
        .replace(/<\s*br\s*\/?>/gi, "\n")
        .replace(/<\s*\/(p|div|h[1-6]|li|blockquote|pre)\s*>/gi, "\n")
        .replace(/<\s*li[^>]*>/gi, "• ")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&amp;/g, "&")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function veventLines(input: IcsEventInput): string[] {
    const lines: string[] = [
        "BEGIN:VEVENT",
        `UID:${input.uid}`,
        `SEQUENCE:${Math.max(0, Math.floor(input.sequence))}`,
        `DTSTAMP:${utcStamp(input.now ?? new Date())}`,
    ];

    if (input.allDay) {
        const firstDay = dhakaDateKey(input.startAt);
        const lastDay = dhakaDateKey(input.endAt ?? input.startAt);
        const endKey = addDaysToKey(lastDay < firstDay ? firstDay : lastDay, 1);
        lines.push(`DTSTART;VALUE=DATE:${dateValue(firstDay)}`, `DTEND;VALUE=DATE:${dateValue(endKey)}`);
    } else {
        const end = effectiveEnd({ startAt: input.startAt, endAt: input.endAt, allDay: false });
        lines.push(`DTSTART:${utcStamp(input.startAt)}`, `DTEND:${utcStamp(end)}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(input.title)}`);
    if (input.description) lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
    if (input.location) lines.push(`LOCATION:${escapeIcsText(input.location)}`);
    if (input.url) lines.push(`URL:${input.url.replace(/[\r\n]/g, "")}`);
    if (input.organizerName || input.organizerEmail) {
        const host = input.uid.includes("@") ? input.uid.split("@").pop() : "localhost";
        const email = (input.organizerEmail || `noreply@${host}`).replace(/[\r\n]/g, "");
        const cn = input.organizerName ? `;CN=${paramValue(input.organizerName)}` : "";
        lines.push(`ORGANIZER${cn}:mailto:${email}`);
    }
    lines.push(`STATUS:${input.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`);
    lines.push("TRANSP:OPAQUE", "END:VEVENT");
    return lines;
}

function calendar(method: IcsMethod, events: string[][]): string {
    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//ASM Portal//Notice Board//BN",
        "CALSCALE:GREGORIAN",
        `METHOD:${method}`,
        ...events.flat(),
        "END:VCALENDAR",
    ];
    return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

export function buildIcs(input: IcsEventInput): string {
    return calendar(input.method, [veventLines(input)]);
}

/**
 * Several programs in one importable file (METHOD:PUBLISH) — e.g. every session
 * of a recurring meeting. Each keeps its own UID, so later per-session
 * REQUEST/CANCEL mails still update the right calendar entry.
 */
export function buildIcsBundle(inputs: Omit<IcsEventInput, "method">[]): string {
    return calendar("PUBLISH", inputs.map((i) => veventLines({ ...i, method: "PUBLISH" })));
}
