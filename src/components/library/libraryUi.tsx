"use client";

import { cn } from "@/lib/utils";
import { daysLeft, statusLabel } from "@/lib/library/rules";

/** "2026-12-15" → "15 Dec 2026" */
export function formatDate(value: string | null | undefined): string {
    if (!value) return "";
    const [y, m, d] = value.slice(0, 10).split("-").map(Number);
    if (!y || !m || !d) return value;
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
    if (!value) return "";
    return new Date(value).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

const PALETTE = [
    "from-emerald-500 to-teal-600",
    "from-sky-500 to-indigo-600",
    "from-amber-500 to-orange-600",
    "from-rose-500 to-pink-600",
    "from-violet-500 to-purple-600",
    "from-slate-500 to-slate-700",
];

function paletteFor(title: string) {
    let hash = 0;
    for (const ch of title) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[hash % PALETTE.length];
}

/** Cover photo, or a coloured spine with the title when there is none. */
export function BookCover({
    title,
    coverUrl,
    className,
}: {
    title: string;
    coverUrl?: string | null;
    className?: string;
}) {
    if (coverUrl) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={coverUrl}
                alt={`${title} — কভার`}
                loading="lazy"
                className={cn("object-cover bg-slate-100", className)}
            />
        );
    }
    return (
        <div
            className={cn(
                "bg-gradient-to-br text-white flex items-center justify-center p-3 text-center",
                paletteFor(title),
                className
            )}
            aria-label={`${title} — কভার নেই`}
        >
            <span className="font-bold leading-tight line-clamp-4 text-sm drop-shadow">{title}</span>
        </div>
    );
}

const STATUS_STYLES: Record<string, string> = {
    PENDING: "bg-amber-100 text-amber-800",
    APPROVED: "bg-sky-100 text-sky-800",
    BORROWED: "bg-emerald-100 text-emerald-800",
    RETURNED: "bg-slate-100 text-slate-700",
    REJECTED: "bg-red-100 text-red-700",
    CANCELLED: "bg-slate-100 text-slate-500",
    LOST: "bg-red-100 text-red-800",
    DAMAGED: "bg-orange-100 text-orange-800",
};

export function StatusBadge({ status, label, overdue }: { status: string; label?: string; overdue?: boolean }) {
    if (overdue) {
        return <span className="shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full bg-red-600 text-white">ওভারডিউ</span>;
    }
    return (
        <span className={cn("shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full", STATUS_STYLES[status] ?? "bg-slate-100 text-slate-700")}>
            {label ?? statusLabel(status)}
        </span>
    );
}

/** "৩ দিন বাকি" / "আজ ফেরতের শেষ দিন" / "২ দিন দেরি" */
export function DueText({ dueDate, today, className }: { dueDate: string; today: string; className?: string }) {
    const left = daysLeft(dueDate, today);
    if (left > 0) return <span className={cn("text-emerald-700", className)}>{left} দিন বাকি</span>;
    if (left === 0) return <span className={cn("text-amber-700 font-semibold", className)}>আজ ফেরতের শেষ দিন</span>;
    return <span className={cn("text-red-600 font-semibold", className)}>{-left} দিন দেরি</span>;
}

export const inputClass =
    "w-full min-w-0 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-colors text-sm";

export function Modal({
    open,
    onClose,
    title,
    children,
    wide,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    wide?: boolean;
}) {
    if (!open) return null;
    return (
        <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div
                className={cn(
                    "bg-white w-full rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92vh] overflow-y-auto",
                    wide ? "sm:max-w-2xl" : "sm:max-w-lg"
                )}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sticky top-0 bg-white border-b border-slate-100 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 z-10">
                    <h2 className="font-semibold text-slate-800 truncate">{title}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-9 w-9 shrink-0 rounded-full hover:bg-slate-100 text-slate-500 text-xl leading-none"
                        aria-label="বন্ধ করুন"
                    >
                        ×
                    </button>
                </div>
                <div className="p-4 sm:p-6">{children}</div>
            </div>
        </div>
    );
}
