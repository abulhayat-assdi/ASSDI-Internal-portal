/**
 * Notice board email content — pure builders (no DB, no SMTP) so they can be
 * unit-tested. notify.ts / reminders.ts load the data and send.
 */
import sanitizeHtml from "sanitize-html";
import { escapeHtml, renderEmail } from "@/lib/mailer";
import { bnDate, bnRange, bnWeekday, toBnDigits, type TimeRange } from "./time";

export interface MailEvent extends TimeRange {
    id: string;
    title: string;
    description: string; // sanitized rich-text HTML (or plain text)
    location: string;
    onlineLink: string;
    priority: string;
    status: string;
    cancelReason: string | null;
    sequence: number;
    categoryName: string;
    categoryIcon: string;
    batchNames: string[];
    assigneeNames: string[];
}

export interface MailActionItem {
    task: string;
    assigneeName: string | null;
    dueDate: Date | null;
}

export interface MailMinutes {
    discussion: string;
    decisions: string;
    recordedByName: string;
    actionItems: MailActionItem[];
}

export interface BuiltMail {
    subject: string;
    html: string;
}

export type NoticeMailKind = "created" | "rescheduled" | "cancelled" | "minutes" | "reminder" | "timeline" | "deleted";

const FOOTER = "আপনি এই প্রোগ্রামের প্রাপক হিসেবে এই বার্তাটি পেয়েছেন।";

/** Email-safe subset of the editor's HTML: basic formatting and http(s)/mailto links only. */
export function emailSafeHtml(html: string): string {
    return sanitizeHtml(html, {
        allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "a", "h1", "h2", "h3", "blockquote"],
        allowedAttributes: { a: ["href", "target", "rel"] },
        allowedSchemes: ["http", "https", "mailto"],
        allowProtocolRelative: false,
        transformTags: {
            a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
            h1: "h3",
            h2: "h3",
        },
    }).trim();
}

/** Plain text of rich-text HTML (for the .ics DESCRIPTION). */
export function htmlToText(html: string): string {
    const withBreaks = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|li|h[1-6]|blockquote|div)>/gi, "\n")
        .replace(/<li[^>]*>/gi, "• ");
    const text = sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} });
    return text
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** Text that may be either editor HTML or plain text with line breaks → safe HTML. */
export function richOrPlain(text: string): string {
    if (!text.trim()) return "";
    if (/<[a-z][\s\S]*>/i.test(text)) return emailSafeHtml(text);
    return text
        .trim()
        .split(/\n{2,}/)
        .map((block) => `<p style="margin:0 0 12px;">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
        .join("");
}

/** Only http(s) links become clickable. */
function safeUrl(url: string): string | null {
    const trimmed = url.trim();
    return /^https?:\/\/[^\s"'<>]+$/i.test(trimmed) ? trimmed : null;
}

/** Weekday + Bangla range, e.g. "শনিবার, ২০ ডিসেম্বর, সকাল ১০:০০ – দুপুর ১:০০". */
export function bnWhen(range: TimeRange): string {
    return `${bnWeekday(range.startAt)}, ${bnRange(range)}`;
}

function row(label: string, valueHtml: string | null | undefined): string {
    if (!valueHtml) return "";
    return (
        `<tr><td style="padding:6px 12px 6px 0;color:#6b7280;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;">${valueHtml}</td></tr>`
    );
}

function table(rows: string[]): string {
    const body = rows.filter(Boolean).join("");
    return body ? `<table style="border-collapse:collapse;margin:0 0 16px;font-size:14px;">${body}</table>` : "";
}

const PRIORITY_BN: Record<string, string> = { important: "গুরুত্বপূর্ণ", urgent: "জরুরি" };

/** The event's detail table (category, time, place, link, batches, assignees, priority). */
export function eventDetailsHtml(event: MailEvent, opts: { timeHtml?: string } = {}): string {
    const link = safeUrl(event.onlineLink);
    return table([
        row("ধরন", escapeHtml(`${event.categoryIcon} ${event.categoryName}`.trim())),
        row("সময়", opts.timeHtml ?? escapeHtml(bnWhen(event))),
        row("স্থান", event.location.trim() ? escapeHtml(event.location.trim()) : null),
        row("অনলাইন লিংক", link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link)}</a>` : null),
        row("ব্যাচ", event.batchNames.length ? escapeHtml(event.batchNames.join(", ")) : null),
        row("দায়িত্বপ্রাপ্ত", event.assigneeNames.length ? escapeHtml(event.assigneeNames.join(", ")) : null),
        row("গুরুত্ব", PRIORITY_BN[event.priority] ? escapeHtml(PRIORITY_BN[event.priority]) : null),
    ]);
}

function descriptionHtml(event: MailEvent): string {
    const safe = richOrPlain(event.description);
    return safe ? `<div style="margin:0 0 16px;font-size:14px;line-height:1.6;">${safe}</div>` : "";
}

function urgentPrefix(event: MailEvent): string {
    return event.priority === "urgent" ? "[জরুরি] " : "";
}

function p(text: string): string {
    return `<p style="margin:0 0 12px;">${escapeHtml(text)}</p>`;
}

interface Common {
    courseName: string;
    eventUrl: string;
    actorName?: string;
}

function wrap(common: Common, heading: string, bodyHtml: string): string {
    return renderEmail({
        courseName: common.courseName,
        heading,
        bodyHtml,
        ctaLabel: "নোটিশ বোর্ডে দেখুন",
        ctaUrl: common.eventUrl,
        footerNote: FOOTER,
    });
}

function byLine(actorName?: string): string {
    return actorName?.trim() ? p(`যোগ করেছেন: ${actorName.trim()}`) : "";
}

export function buildCreatedMail(event: MailEvent, common: Common & { occurrenceCount?: number }): BuiltMail {
    const repeat =
        common.occurrenceCount && common.occurrenceCount > 1
            ? p(`এটি একটি পুনরাবৃত্ত প্রোগ্রাম — মোট ${toBnDigits(common.occurrenceCount)}টি সেশন। নিচে প্রথম সেশনের সময় দেওয়া হলো; সব সেশন একসাথে ক্যালেন্ডারে নিতে সংযুক্ত "all-sessions.ics" খুলুন।`)
            : "";
    return {
        subject: `${urgentPrefix(event)}নতুন প্রোগ্রাম: ${event.title} — ${bnRange(event)}`,
        html: wrap(
            common,
            `নতুন প্রোগ্রাম: ${event.title}`,
            repeat + eventDetailsHtml(event) + descriptionHtml(event) + byLine(common.actorName),
        ),
    };
}

export function buildRescheduledMail(event: MailEvent, previous: TimeRange, common: Common): BuiltMail {
    const timeHtml =
        `<span style="text-decoration:line-through;color:#9ca3af;">${escapeHtml(bnWhen(previous))}</span>` +
        `<br><strong>${escapeHtml(bnWhen(event))}</strong>`;
    return {
        subject: `${urgentPrefix(event)}সময় পরিবর্তন: ${event.title}`,
        html: wrap(
            common,
            `সময় পরিবর্তন: ${event.title}`,
            p(`আগের সময় → নতুন সময়: ${bnWhen(previous)} → ${bnWhen(event)}`) +
                eventDetailsHtml(event, { timeHtml }) +
                descriptionHtml(event) +
                (common.actorName?.trim() ? p(`পরিবর্তন করেছেন: ${common.actorName.trim()}`) : ""),
        ),
    };
}

export function buildCancelledMail(event: MailEvent, common: Common): BuiltMail {
    const reason = event.cancelReason?.trim();
    return {
        subject: `বাতিল: ${event.title}`,
        html: wrap(
            common,
            `বাতিল: ${event.title}`,
            `<p style="margin:0 0 12px;color:#b91c1c;font-weight:bold;">এই প্রোগ্রামটি বাতিল করা হয়েছে।</p>` +
                (reason ? `<p style="margin:0 0 12px;"><strong>কারণ:</strong> ${escapeHtml(reason).replace(/\n/g, "<br>")}</p>` : "") +
                eventDetailsHtml(event) +
                (common.actorName?.trim() ? p(`বাতিল করেছেন: ${common.actorName.trim()}`) : ""),
        ),
    };
}

export function buildReminderMail(event: MailEvent, common: Common): BuiltMail {
    return {
        subject: `রিমাইন্ডার: ${event.title} — ১ ঘণ্টা পর শুরু`,
        html: wrap(
            common,
            `রিমাইন্ডার: ${event.title}`,
            p("এই প্রোগ্রামটি প্রায় ১ ঘণ্টা পর শুরু হবে।") + eventDetailsHtml(event) + descriptionHtml(event),
        ),
    };
}

/** Due date (a @db.Date, i.e. UTC midnight of the day) → "২০ ডিসেম্বর ২০২৬". */
export function bnDueDate(d: Date): string {
    const key = d.toISOString().slice(0, 10);
    // bnDate reads the Dhaka day; Dhaka noon of that key is safely inside it.
    return bnDate(new Date(`${key}T06:00:00Z`), true);
}

export function actionItemsTable(items: MailActionItem[]): string {
    if (!items.length) return "";
    const th = (t: string) => `<th style="text-align:left;padding:6px 8px;border-bottom:2px solid #e5e7eb;">${escapeHtml(t)}</th>`;
    const td = (h: string) => `<td style="padding:6px 8px;border-bottom:1px solid #f3f4f6;vertical-align:top;">${h}</td>`;
    const rows = items
        .map(
            (item, i) =>
                `<tr>${td(escapeHtml(toBnDigits(i + 1)))}${td(escapeHtml(item.task).replace(/\n/g, "<br>"))}` +
                `${td(escapeHtml(item.assigneeName ?? "—"))}${td(escapeHtml(item.dueDate ? bnDueDate(item.dueDate) : "—"))}</tr>`,
        )
        .join("");
    return (
        `<table style="border-collapse:collapse;width:100%;margin:0 0 16px;font-size:14px;">` +
        `<thead><tr>${th("#")}${th("কাজ")}${th("দায়িত্বপ্রাপ্ত")}${th("শেষ তারিখ")}</tr></thead><tbody>${rows}</tbody></table>`
    );
}

export function buildMinutesMail(event: MailEvent, minutes: MailMinutes, common: Common): BuiltMail {
    const section = (title: string, html: string) =>
        html ? `<h3 style="margin:20px 0 8px;font-size:16px;color:#1a1a2e;">${escapeHtml(title)}</h3>${html}` : "";
    const recorder = minutes.recordedByName.trim() || common.actorName?.trim();
    return {
        subject: `মিটিং মিনিটস: ${event.title}`,
        html: wrap(
            common,
            `মিটিং মিনিটস: ${event.title}`,
            eventDetailsHtml(event) +
                section("আলোচনা", richOrPlain(minutes.discussion)) +
                section("সিদ্ধান্ত", richOrPlain(minutes.decisions)) +
                section("করণীয় (Action items)", actionItemsTable(minutes.actionItems)) +
                (recorder ? p(`লিখেছেন: ${recorder}`) : ""),
        ),
    };
}

/**
 * One summary mail for a batch timeline applied from a template (instead of
 * one "created" mail per program). Programs are listed in time order, grouped
 * by batch when several batches were chosen.
 */
export function buildTimelineSummaryMail(
    events: MailEvent[],
    common: Common & { templateName?: string },
): BuiltMail {
    const sorted = [...events].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    const batchNames = [...new Set(sorted.flatMap((e) => e.batchNames))];
    const count = toBnDigits(sorted.length);
    const batchLabel = batchNames.join(", ");
    const th = (t: string) =>
        `<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb;color:#374151;font-size:13px;">${escapeHtml(t)}</th>`;
    const td = (h: string) => `<td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;vertical-align:top;font-size:13px;">${h}</td>`;
    const tableFor = (list: MailEvent[]) =>
        `<table style="border-collapse:collapse;width:100%;margin:0 0 16px;">` +
        `<tr>${th("ধরন")}${th("প্রোগ্রাম")}${th("সময়")}</tr>` +
        list
            .map(
                (e) =>
                    `<tr>${td(escapeHtml(`${e.categoryIcon} ${e.categoryName}`.trim()))}${td(`<strong>${escapeHtml(e.title)}</strong>`)}${td(escapeHtml(bnWhen(e)))}</tr>`,
            )
            .join("") +
        `</table>`;
    const groups =
        batchNames.length > 1
            ? batchNames
                  .map((b) => `<h3 style="margin:16px 0 6px;font-size:15px;">${escapeHtml(b)}</h3>` + tableFor(sorted.filter((e) => e.batchNames.includes(b))))
                  .join("")
            : tableFor(sorted);
    const intro = p(
        `${batchLabel ? `${batchLabel} — ` : ""}মোট ${count}টি প্রোগ্রাম নোটিশ বোর্ডে যোগ করা হয়েছে` +
            (common.templateName?.trim() ? ` ("${common.templateName.trim()}" টেমপ্লেট থেকে)।` : "।"),
    );
    const icsNote = p("প্রতিটি প্রোগ্রামের ক্যালেন্ডার ফাইল (.ics) সংযুক্ত আছে — খুলে নিজের ক্যালেন্ডারে যোগ করতে পারেন।");
    return {
        subject: `নতুন ব্যাচ টাইমলাইন${batchLabel ? `: ${batchLabel}` : ""} — ${count}টি প্রোগ্রাম`,
        html: wrap(common, `নতুন ব্যাচ টাইমলাইন${batchLabel ? `: ${batchLabel}` : ""}`, intro + groups + icsNote + byLine(common.actorName)),
    };
}

/**
 * Programs deleted from the board while still upcoming (one, or several
 * occurrences of a series): for recipients they are cancelled.
 */
export function buildDeletedMail(events: MailEvent[], common: Common): BuiltMail {
    const sorted = [...events].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    const by = common.actorName?.trim() ? p(`মুছেছেন: ${common.actorName.trim()}`) : "";
    const note = p("এই প্রোগ্রাম আর অনুষ্ঠিত হবে না — নোটিশ বোর্ড থেকে মুছে ফেলা হয়েছে। সংযুক্ত ক্যালেন্ডার ফাইল খুললে আপনার ক্যালেন্ডার থেকেও সরে যাবে।");
    if (sorted.length === 1) {
        const event = sorted[0];
        return {
            subject: `বাতিল: ${event.title} — ${bnRange(event)}`,
            html: wrap(common, `বাতিল: ${event.title}`, note + eventDetailsHtml(event) + by),
        };
    }
    const rows = sorted
        .map(
            (e) =>
                `<tr><td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;"><strong>${escapeHtml(e.title)}</strong></td>` +
                `<td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;">${escapeHtml(bnWhen(e))}</td></tr>`,
        )
        .join("");
    const titles = [...new Set(sorted.map((e) => e.title))];
    const head = titles.length === 1 ? titles[0] : `${toBnDigits(sorted.length)}টি প্রোগ্রাম`;
    return {
        subject: `বাতিল: ${head} — ${toBnDigits(sorted.length)}টি সেশন`,
        html: wrap(
            common,
            `বাতিল: ${head}`,
            note + `<table style="border-collapse:collapse;width:100%;margin:0 0 16px;">${rows}</table>` + by,
        ),
    };
}

/** EmailLog kind per mail. */
export const NOTICE_MAIL_LOG_KIND: Record<NoticeMailKind, string> = {
    created: "notice_created",
    rescheduled: "notice_rescheduled",
    cancelled: "notice_cancelled",
    minutes: "notice_minutes",
    reminder: "notice_reminder",
    timeline: "notice_timeline",
    deleted: "notice_deleted",
};

/**
 * EmailLog dedupe key. Sequence-based kinds dedupe a double call for the same
 * version of the event; `stamp` (ms) makes legitimate re-sends unique.
 */
export function noticeDedupeKey(kind: NoticeMailKind, eventId: string, sequence: number, stamp?: number): string {
    const base = `${NOTICE_MAIL_LOG_KIND[kind]}:${eventId}:${sequence}`;
    return stamp === undefined ? base : `${base}:${stamp}`;
}
