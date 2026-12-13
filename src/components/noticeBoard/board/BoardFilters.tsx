"use client";

import { Search, User, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { NoticeBoardMeta } from "@/components/noticeBoard/api";
import type { NoticeScope } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { SCOPE_TABS, bnDate, tint } from "./utils";

export interface BoardFilterState {
    scope: NoticeScope;
    categoryId: string;
    batchId: string;
    q: string;
    mine: boolean;
    from: string;
    to: string;
}

interface Props {
    meta: NoticeBoardMeta;
    value: BoardFilterState;
    onChange(patch: Partial<BoardFilterState>): void;
}

const keyLabel = (key: string) => bnDate(new Date(`${key}T00:00:00+06:00`));

export default function BoardFilters({ meta, value, onChange }: Props) {
    const [q, setQ] = useState(value.q);

    // Keep the box in sync when the URL changes elsewhere (back button, reset).
    useEffect(() => setQ(value.q), [value.q]);

    useEffect(() => {
        if (q === value.q) return;
        const t = setTimeout(() => onChange({ q }), 350);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q]);

    const activeBatches = meta.batches.filter((b) => b.status !== "archived" && b.status !== "Completed");
    const archivedBatches = meta.batches.filter((b) => b.status === "archived" || b.status === "Completed");
    const hasExtra = Boolean(value.categoryId || value.batchId || value.q || value.mine || value.from || value.to);

    return (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            {/* Scope tabs + mine */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-1" role="tablist" aria-label="সময়">
                    {SCOPE_TABS.map((t) => (
                        <button
                            key={t.value}
                            type="button"
                            role="tab"
                            aria-selected={value.scope === t.value}
                            onClick={() => onChange({ scope: t.value, from: "", to: "" })}
                            className={cn(
                                "rounded-md px-3 py-1.5 text-sm font-medium transition",
                                value.scope === t.value ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
                            )}
                        >
                            {t.value === "finished" ? "শেষ হয়েছে / আর্কাইভ" : t.label}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => onChange({ mine: !value.mine })}
                    aria-pressed={value.mine}
                    className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                        value.mine ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                    )}
                >
                    <User className="h-4 w-4" /> আমার
                </button>
            </div>

            {/* Search + batch */}
            <div className="flex flex-col gap-2 sm:flex-row">
                <label className="relative flex-1">
                    <span className="sr-only">খুঁজুন</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                        type="search"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="শিরোনাম, স্থান বা বিবরণে খুঁজুন…"
                        className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                </label>
                <select
                    value={value.batchId}
                    onChange={(e) => onChange({ batchId: e.target.value })}
                    aria-label="ব্যাচ"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 sm:w-56"
                >
                    <option value="">সব ব্যাচ</option>
                    {activeBatches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                    {archivedBatches.length > 0 && (
                        <optgroup label="শেষ হওয়া ব্যাচ">
                            {archivedBatches.map((b) => (
                                <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                        </optgroup>
                    )}
                </select>
            </div>

            {/* Category chips */}
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
                <Chip active={!value.categoryId} onClick={() => onChange({ categoryId: "" })}>সব</Chip>
                {meta.categories.filter((c) => !c.archived).map((c) => {
                    const active = value.categoryId === c.id;
                    return (
                        <button
                            key={c.id}
                            type="button"
                            onClick={() => onChange({ categoryId: active ? "" : c.id })}
                            aria-pressed={active}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm font-medium transition"
                            style={
                                active
                                    ? { backgroundColor: c.color, borderColor: c.color, color: "#fff" }
                                    : { backgroundColor: tint(c.color, 10), borderColor: tint(c.color, 35), color: c.color }
                            }
                        >
                            <span aria-hidden>{c.icon}</span>
                            {c.name}
                        </button>
                    );
                })}
            </div>

            {hasExtra && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-xs">
                    {(value.from || value.to) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">
                            📅 {value.from && keyLabel(value.from)}
                            {value.to && value.to !== value.from && ` – ${keyLabel(value.to)}`}
                            <button type="button" aria-label="তারিখ ফিল্টার সরান" onClick={() => onChange({ from: "", to: "" })}>
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            setQ("");
                            onChange({ categoryId: "", batchId: "", q: "", mine: false, from: "", to: "" });
                        }}
                        className="text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
                    >
                        সব ফিল্টার মুছুন
                    </button>
                </div>
            )}
        </div>
    );
}

function Chip({ active, onClick, children }: { active: boolean; onClick(): void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={cn(
                "inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-sm font-medium transition",
                active ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
            )}
        >
            {children}
        </button>
    );
}
