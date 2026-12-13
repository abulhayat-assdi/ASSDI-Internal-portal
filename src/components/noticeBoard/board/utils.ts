import type { NoticeEventDTO, NoticeEventDetailDTO, NoticePriority, NoticeScope } from "@/lib/noticeBoard/types";
import {
    addDaysToKey, bnDate, bnRange, bnWeekday, dhakaDateKey, effectiveEnd, timePhase, toBnDigits, weekdayOfKey,
    type PhaseInfo, type TimeRange,
} from "@/lib/noticeBoard/time";

export const rangeOf = (e: Pick<NoticeEventDTO, "startAt" | "endAt" | "allDay">): TimeRange => ({
    startAt: new Date(e.startAt),
    endAt: e.endAt ? new Date(e.endAt) : null,
    allDay: e.allDay,
});

export const phaseOf = (e: NoticeEventDTO, now: Date): PhaseInfo => timePhase(rangeOf(e), now);

export const rangeText = (e: NoticeEventDTO) => bnRange(rangeOf(e));

/** Dhaka "YYYY-MM-DD" of the program's first day. */
export const startKeyOf = (e: NoticeEventDTO) => dhakaDateKey(new Date(e.startAt));

/** Dhaka "YYYY-MM-DD" of the program's last day (inclusive). */
export function lastKeyOf(e: NoticeEventDTO): string {
    const end = effectiveEnd(rangeOf(e));
    return dhakaDateKey(new Date(end.getTime() - 1));
}

export const isMultiDay = (e: NoticeEventDTO) => startKeyOf(e) !== lastKeyOf(e);

export const isMeeting = (e: NoticeEventDTO) => e.category.isMeeting;

/** Bangla day header: আজ / আগামীকাল / গতকাল / "২০ ডিসেম্বর · শনিবার". */
export function dayHeader(key: string, todayKey: string): { label: string; sub: string } {
    const d = new Date(`${key}T00:00:00+06:00`);
    const sameYear = key.slice(0, 4) === todayKey.slice(0, 4);
    const full = `${bnDate(d, !sameYear)} · ${bnWeekday(d)}`;
    if (key === todayKey) return { label: "আজ", sub: full };
    if (key === addDaysToKey(todayKey, 1)) return { label: "আগামীকাল", sub: full };
    if (key === addDaysToKey(todayKey, -1)) return { label: "গতকাল", sub: full };
    return { label: full, sub: "" };
}

export const PRIORITY_META: Record<NoticePriority, { label: string; cls: string } | null> = {
    normal: null,
    important: { label: "গুরুত্বপূর্ণ", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    urgent: { label: "জরুরি", cls: "bg-red-50 text-red-700 border-red-200" },
};

export const SCOPE_TABS: { value: NoticeScope; label: string }[] = [
    { value: "upcoming", label: "আসন্ন" },
    { value: "ongoing", label: "চলমান" },
    { value: "finished", label: "শেষ হয়েছে" },
    { value: "all", label: "সব" },
];

/** A soft tint of any CSS colour (category colours are admin-picked). */
export const tint = (color: string, pct = 12) => `color-mix(in srgb, ${color || "#64748b"} ${pct}%, white)`;

export function phaseChipClass(info: PhaseInfo): string {
    if (info.phase === "ongoing") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (info.phase === "finished") return "bg-slate-100 text-slate-500 border-slate-200";
    if (info.daysUntilStart === 0) return "bg-blue-50 text-blue-700 border-blue-200";
    if (info.daysUntilStart === 1) return "bg-indigo-50 text-indigo-700 border-indigo-200";
    return "bg-slate-50 text-slate-600 border-slate-200";
}

export const bn = toBnDigits;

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

/** Neat Bangla plain-text summary for WhatsApp / clipboard. */
export function shareText(e: NoticeEventDTO | NoticeEventDetailDTO, link?: string): string {
    const lines: string[] = [];
    lines.push(`${e.category.icon || "📋"} *${e.title}*`);
    lines.push(`🏷️ ${e.category.name}`);
    if (e.priority === "urgent") lines.push("🔴 জরুরি");
    else if (e.priority === "important") lines.push("🟠 গুরুত্বপূর্ণ");
    if (e.status === "cancelled") lines.push(`❌ বাতিল${e.cancelReason ? ` — ${e.cancelReason}` : ""}`);
    if (e.status === "completed") lines.push("✅ সম্পন্ন");
    lines.push(`🗓️ ${rangeText(e)}`);
    if (e.location) lines.push(`📍 ${e.location}`);
    if (e.onlineLink) lines.push(`🔗 ${e.onlineLink}`);
    if (e.batches.length) lines.push(`🎓 ব্যাচ: ${e.batches.map((b) => b.name).join(", ")}`);
    if (e.assignees.length) lines.push(`👤 দায়িত্বে: ${e.assignees.map((a) => a.displayName).join(", ")}`);
    const desc = htmlToText(e.description);
    if (desc) {
        lines.push("");
        lines.push(desc.length > 700 ? `${desc.slice(0, 700)}…` : desc);
    }
    if (link) {
        lines.push("");
        lines.push(`বিস্তারিত: ${link}`);
    }
    return lines.join("\n");
}

const HISTORY_LABELS: Record<string, string> = {
    created: "তৈরি করা হয়েছে",
    create: "তৈরি করা হয়েছে",
    updated: "আপডেট করা হয়েছে",
    update: "আপডেট করা হয়েছে",
    adjusted: "সময় পরিবর্তন",
    rescheduled: "সময় পরিবর্তন",
    pinned: "পিন করা হয়েছে",
    pin: "পিন করা হয়েছে",
    unpinned: "আনপিন করা হয়েছে",
    unpin: "আনপিন করা হয়েছে",
    completed: "সম্পন্ন করা হয়েছে",
    complete: "সম্পন্ন করা হয়েছে",
    cancelled: "বাতিল করা হয়েছে",
    cancel: "বাতিল করা হয়েছে",
    reopened: "আবার চালু করা হয়েছে",
    reopen: "আবার চালু করা হয়েছে",
    duplicated: "ডুপ্লিকেট থেকে তৈরি",
    duplicate: "ডুপ্লিকেট থেকে তৈরি",
    minutes: "মিনিটস সংরক্ষণ",
    minutes_saved: "মিনিটস সংরক্ষণ",
    minutes_emailed: "মিনিটস ইমেইল করা হয়েছে",
    emailed: "ইমেইল পাঠানো হয়েছে",
    template: "টেমপ্লেট থেকে তৈরি",
    migrated: "পুরোনো নোটিশ থেকে আনা হয়েছে",
};

export const historyLabel = (action: string) => HISTORY_LABELS[action] ?? action;

const FIELD_LABELS: Record<string, string> = {
    title: "শিরোনাম",
    description: "বিবরণ",
    startAt: "শুরু",
    endAt: "শেষ",
    allDay: "সারাদিন",
    location: "স্থান",
    onlineLink: "অনলাইন লিংক",
    priority: "অগ্রাধিকার",
    pinned: "পিন",
    status: "স্ট্যাটাস",
    category: "ক্যাটাগরি",
    categoryId: "ক্যাটাগরি",
    batches: "ব্যাচ",
    assignees: "দায়িত্বপ্রাপ্ত",
    cancelReason: "বাতিলের কারণ",
    emailEnabled: "ইমেইল",
};

export const fieldLabel = (k: string) => FIELD_LABELS[k] ?? k;

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Readable value for a history change entry. */
export function historyValue(v: unknown): string {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? "হ্যাঁ" : "না";
    if (typeof v === "string") {
        if (ISO_RE.test(v)) {
            const d = new Date(v);
            if (!Number.isNaN(d.getTime())) return bnRange({ startAt: d, endAt: null, allDay: false });
        }
        if (v === "urgent") return "জরুরি";
        if (v === "important") return "গুরুত্বপূর্ণ";
        if (v === "normal") return "সাধারণ";
        if (v === "scheduled") return "নির্ধারিত";
        if (v === "completed") return "সম্পন্ন";
        if (v === "cancelled") return "বাতিল";
        return v.length > 80 ? `${v.slice(0, 80)}…` : v;
    }
    if (typeof v === "number") return toBnDigits(v);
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

export function bnDateTime(iso: string): string {
    const d = new Date(iso);
    return bnRange({ startAt: d, endAt: null, allDay: false });
}

export function fileSize(bytes: number): string {
    if (bytes < 1024) return `${toBnDigits(bytes)} B`;
    if (bytes < 1024 * 1024) return `${toBnDigits((bytes / 1024).toFixed(0))} KB`;
    return `${toBnDigits((bytes / 1024 / 1024).toFixed(1))} MB`;
}

/** Saturday that starts the (Bangladesh) week containing `key`. */
export function weekStartKey(key: string): string {
    const wd = weekdayOfKey(key); // 0=Sun..6=Sat
    return addDaysToKey(key, -((wd + 1) % 7));
}

export { addDaysToKey, bnDate, bnWeekday, dhakaDateKey, toBnDigits };
