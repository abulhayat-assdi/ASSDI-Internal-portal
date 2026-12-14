"use client";

import { cn } from "@/lib/utils";
import { bn } from "./utils";

export type SummaryKey = "today" | "ongoing" | "week" | "upcoming";

export interface SummaryCounts {
    today: number;
    ongoing: number;
    week: number;
    upcoming: number;
}

const CARDS: { key: SummaryKey; label: string; icon: string; cls: string; ring: string }[] = [
    { key: "today", label: "আজ", icon: "📅", cls: "from-emerald-500 to-emerald-600", ring: "ring-emerald-500" },
    { key: "ongoing", label: "চলমান", icon: "🟢", cls: "from-teal-500 to-cyan-600", ring: "ring-teal-500" },
    { key: "week", label: "এই সপ্তাহ", icon: "🗓️", cls: "from-blue-500 to-indigo-600", ring: "ring-blue-500" },
    { key: "upcoming", label: "সামনে", icon: "⏭️", cls: "from-violet-500 to-purple-600", ring: "ring-violet-500" },
];

export default function SummaryCards({
    counts,
    loading,
    active,
    onPick,
}: {
    counts: SummaryCounts;
    loading: boolean;
    active: SummaryKey | null;
    onPick(key: SummaryKey): void;
}) {
    return (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {CARDS.map((c) => (
                <button
                    key={c.key}
                    type="button"
                    onClick={() => onPick(c.key)}
                    aria-pressed={active === c.key}
                    className={cn(
                        "flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:p-4",
                        active === c.key && `ring-2 ${c.ring}`,
                    )}
                >
                    <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-lg text-white sm:h-12 sm:w-12", c.cls)}>
                        {c.icon}
                    </span>
                    <span className="min-w-0">
                        <span className="block text-2xl font-bold leading-none text-slate-900">
                            {loading ? <span className="inline-block h-6 w-8 animate-pulse rounded bg-slate-200 align-middle" /> : bn(counts[c.key])}
                        </span>
                        <span className="mt-1 block text-xs text-slate-500 sm:text-sm">{c.label}</span>
                    </span>
                </button>
            ))}
        </div>
    );
}
