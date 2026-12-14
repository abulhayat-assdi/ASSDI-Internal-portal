import { kindConfig, type KindConfig } from "@/lib/noticeBoard/kinds";
import type { NoticeEventDTO, NoticeEventDetailDTO, NoticePriority, NoticeScope } from "@/lib/noticeBoard/types";
import {
    addDaysToKey, dhakaDateKey, effectiveEnd, enDate, enPhaseLabel, enRange, enTime, enWeekday, timePhase, weekdayOfKey,
    type PhaseInfo, type TimeRange,
} from "@/lib/noticeBoard/time";

export const rangeOf = (e: Pick<NoticeEventDTO, "startAt" | "endAt" | "allDay">): TimeRange => ({
    startAt: new Date(e.startAt),
    endAt: e.endAt ? new Date(e.endAt) : null,
    allDay: e.allDay,
});

export const phaseOf = (e: NoticeEventDTO, now: Date): PhaseInfo => timePhase(rangeOf(e), now);

export const rangeText = (e: NoticeEventDTO) => enRange(rangeOf(e));

/** Dhaka "YYYY-MM-DD" of the program's first day. */
export const startKeyOf = (e: NoticeEventDTO) => dhakaDateKey(new Date(e.startAt));

/** Dhaka "YYYY-MM-DD" of the program's last day (inclusive). */
export function lastKeyOf(e: NoticeEventDTO): string {
    const end = effectiveEnd(rangeOf(e));
    return dhakaDateKey(new Date(end.getTime() - 1));
}

export const isMultiDay = (e: NoticeEventDTO) => startKeyOf(e) !== lastKeyOf(e);

/** Fields this program's category kind (form type) has. */
export const kindOf = (e: NoticeEventDTO): KindConfig => kindConfig(e.category.kind);

/** Complete / Cancel / minutes apply to meeting kinds. */
export const isMeeting = (e: NoticeEventDTO) => e.category.isMeeting || kindOf(e).meetingActions;

/** Label for the program's link, by kind ("Application link", "Meeting link", …). */
export const linkLabel = (e: NoticeEventDTO) => kindOf(e).link?.label ?? "Link";

/** Dhaka midnight of a "YYYY-MM-DD" key, as a Date (for the en* formatters). */
export const keyDate = (key: string) => new Date(`${key}T00:00:00+06:00`);

/** Day header: Today / Tomorrow / Yesterday / "Sat, 20 Dec". */
export function dayHeader(key: string, todayKey: string): { label: string; sub: string } {
    const d = keyDate(key);
    const sameYear = key.slice(0, 4) === todayKey.slice(0, 4);
    const full = `${enWeekday(d, true)}, ${enDate(d, !sameYear)}`;
    if (key === todayKey) return { label: "Today", sub: full };
    if (key === addDaysToKey(todayKey, 1)) return { label: "Tomorrow", sub: full };
    if (key === addDaysToKey(todayKey, -1)) return { label: "Yesterday", sub: full };
    return { label: full, sub: "" };
}

export const PRIORITY_META: Record<NoticePriority, { label: string; cls: string } | null> = {
    normal: null,
    important: { label: "Important", cls: "bg-amber-50 text-amber-700 ring-amber-200" },
    urgent: { label: "Urgent", cls: "bg-red-50 text-red-700 ring-red-200" },
};

/** Board tabs. "week" is client-only: every program that touches the next 7 days. */
export type BoardTab = NoticeScope | "week";

export const BOARD_TABS: { value: BoardTab; label: string }[] = [
    { value: "upcoming", label: "Upcoming" },
    { value: "ongoing", label: "Ongoing" },
    { value: "week", label: "This week" },
    { value: "finished", label: "Past" },
    { value: "all", label: "All" },
];

/** A soft tint of any CSS colour (category colours are admin-picked). */
export const tint = (color: string, pct = 12) => `color-mix(in srgb, ${color || "#64748b"} ${pct}%, white)`;

export function phaseChipClass(info: PhaseInfo): string {
    if (info.phase === "ongoing") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    if (info.phase === "finished") return "bg-slate-100 text-slate-500 ring-slate-200";
    if (info.daysUntilStart === 0) return "bg-blue-50 text-blue-700 ring-blue-200";
    if (info.daysUntilStart === 1) return "bg-indigo-50 text-indigo-700 ring-indigo-200";
    return "bg-slate-50 text-slate-600 ring-slate-200";
}

/** Status chip for a program: Completed / Cancelled / phase label (Today, In 5 days, Ended…). */
export function statusChip(e: NoticeEventDTO, now: Date): { label: string; cls: string } {
    if (e.status === "completed") return { label: "Completed", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
    if (e.status === "cancelled") return { label: "Cancelled", cls: "bg-red-50 text-red-700 ring-red-200" };
    const ph = phaseOf(e, now);
    return { label: enPhaseLabel(ph), cls: phaseChipClass(ph) };
}

/** "AB" initials for avatar chips. */
export function initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Plain text of server-sanitized HTML (browser only). */
export function htmlToText(html: string): string {
    if (!html) return "";
    if (typeof window === "undefined") return html.replace(/<[^>]+>/g, " ");
    const withBreaks = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
        .replace(/<li[^>]*>/gi, "• ");
    const doc = new DOMParser().parseFromString(withBreaks, "text/html");
    return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Neat English plain-text summary for WhatsApp / clipboard. */
export function shareText(e: NoticeEventDTO | NoticeEventDetailDTO, link?: string): string {
    const cfg = kindOf(e);
    const lines: string[] = [];
    lines.push(`${e.category.icon || "📋"} *${e.title}*`);
    lines.push(`🏷️ ${e.category.name}`);
    if (e.priority === "urgent") lines.push("🔴 Urgent");
    else if (e.priority === "important") lines.push("🟠 Important");
    if (e.status === "cancelled") lines.push(`❌ Cancelled${e.cancelReason ? ` — ${e.cancelReason}` : ""}`);
    if (e.status === "completed") lines.push("✅ Completed");
    lines.push(`🗓️ ${rangeText(e)}`);
    if (cfg.location && e.location) lines.push(`📍 ${e.location}`);
    if (cfg.link && e.onlineLink) lines.push(`🔗 ${cfg.link.label}: ${e.onlineLink}`);
    if (e.batches.length) lines.push(`🎓 Batches: ${e.batches.map((b) => b.name).join(", ")}`);
    if (cfg.responsible && e.assignees.length) lines.push(`👤 Responsible: ${e.assignees.map((a) => a.displayName).join(", ")}`);
    const desc = htmlToText(e.description);
    if (desc) {
        lines.push("");
        lines.push(desc.length > 700 ? `${desc.slice(0, 700)}…` : desc);
    }
    if (link) {
        lines.push("");
        lines.push(`Details: ${link}`);
    }
    return lines.join("\n");
}

const HISTORY_LABELS: Record<string, string> = {
    created: "Created",
    create: "Created",
    updated: "Updated",
    update: "Updated",
    adjusted: "Time changed",
    rescheduled: "Time changed",
    pinned: "Pinned",
    pin: "Pinned",
    unpinned: "Unpinned",
    unpin: "Unpinned",
    completed: "Marked completed",
    complete: "Marked completed",
    cancelled: "Cancelled",
    cancel: "Cancelled",
    reopened: "Reopened",
    reopen: "Reopened",
    duplicated: "Created as a copy",
    duplicate: "Created as a copy",
    minutes: "Minutes saved",
    minutes_saved: "Minutes saved",
    minutes_emailed: "Minutes emailed",
    emailed: "Email sent",
    template: "Created from a batch timeline",
    migrated: "Imported from the old notice board",
};

export const historyLabel = (action: string) => HISTORY_LABELS[action] ?? action.replace(/_/g, " ");

const FIELD_LABELS: Record<string, string> = {
    title: "Title",
    description: "Description",
    startAt: "Start",
    endAt: "End",
    allDay: "All day",
    location: "Location",
    onlineLink: "Link",
    priority: "Priority",
    pinned: "Pinned",
    status: "Status",
    category: "Category",
    categoryId: "Category",
    batches: "Batches",
    assignees: "Responsible",
    recipients: "Recipients",
    cancelReason: "Cancel reason",
    reason: "Reason",
    emailEnabled: "Email",
    actionItems: "Action items",
};

export const fieldLabel = (k: string) => FIELD_LABELS[k] ?? k;

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const VALUE_WORDS: Record<string, string> = {
    urgent: "Urgent",
    important: "Important",
    normal: "Normal",
    scheduled: "Scheduled",
    completed: "Completed",
    cancelled: "Cancelled",
};

/** Readable value for a history change entry. */
export function historyValue(v: unknown): string {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "string") {
        if (ISO_RE.test(v) && !Number.isNaN(new Date(v).getTime())) return enDateTime(v);
        if (VALUE_WORDS[v]) return VALUE_WORDS[v];
        return v.length > 80 ? `${v.slice(0, 80)}…` : v;
    }
    if (typeof v === "number") return String(v);
    if (Array.isArray(v)) return v.map(historyValue).join(", ");
    if (typeof v === "object") {
        const o = v as Record<string, unknown>;
        if ("name" in o) return String(o.name);
        if ("displayName" in o) return String(o.displayName);
        return JSON.stringify(v);
    }
    return String(v);
}

/** Change rows from a history entry's `changes` ({ field: {from,to} } or { field: value }). */
export function historyChanges(changes: Record<string, unknown> | null | undefined): { field: string; from?: string; to: string }[] {
    if (!changes || typeof changes !== "object") return [];
    return Object.entries(changes).map(([field, v]) => {
        if (v && typeof v === "object" && !Array.isArray(v) && ("from" in v || "to" in v)) {
            const o = v as { from?: unknown; to?: unknown };
            return { field, from: historyValue(o.from), to: historyValue(o.to) };
        }
        return { field, to: historyValue(v) };
    });
}

/** "20 Dec, 10:00 AM" (with the year when it is not this year). */
export function enDateTime(iso: string): string {
    const d = new Date(iso);
    const sameYear = dhakaDateKey(d).slice(0, 4) === dhakaDateKey(new Date()).slice(0, 4);
    return `${enDate(d, !sameYear)}, ${enTime(d)}`;
}

export function fileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Saturday that starts the (Bangladesh) week containing `key`. */
export function weekStartKey(key: string): string {
    const wd = weekdayOfKey(key); // 0=Sun..6=Sat
    return addDaysToKey(key, -((wd + 1) % 7));
}

export { addDaysToKey, dhakaDateKey, enDate, enPhaseLabel, enWeekday };
