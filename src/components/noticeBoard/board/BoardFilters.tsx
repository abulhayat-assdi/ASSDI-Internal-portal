"use client";

import { Check, ChevronDown, Search, SlidersHorizontal, User, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { NoticeBoardMeta } from "@/components/noticeBoard/api";
import { cn } from "@/lib/utils";
import { useDismiss } from "./Menu";
import { BOARD_TABS, enDate, keyDate, type BoardTab } from "./utils";

export interface BoardFilterState {
    tab: BoardTab;
    categoryId: string;
    batchId: string;
    q: string;
    mine: boolean;
    from: string;
    to: string;
}

export type TabCounts = Partial<Record<BoardTab, number | null>>;

interface Props {
    meta: NoticeBoardMeta;
    value: BoardFilterState;
    counts: TabCounts;
    onChange(patch: Partial<BoardFilterState>): void;
}

/** One toolbar: scope tabs with counts on the left, search + category + batch + mine on the right. */
export default function BoardFilters({ meta, value, counts, onChange }: Props) {
    const [q, setQ] = useState(value.q);
    const [mobileOpen, setMobileOpen] = useState(false);

    // Keep the box in sync when the URL changes elsewhere (back button, reset).
    useEffect(() => setQ(value.q), [value.q]);

    useEffect(() => {
        if (q === value.q) return;
        const t = setTimeout(() => onChange({ q }), 350);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q]);

    const categories = meta.categories.filter((c) => !c.archived || c.id === value.categoryId);
    const isOld = (s: string) => s === "archived" || s === "Completed";
    const activeBatches = meta.batches.filter((b) => !isOld(b.status));
    const oldBatches = meta.batches.filter((b) => isOld(b.status));

    const activeCount = [value.categoryId, value.batchId, value.q, value.mine].filter(Boolean).length;
    const hasRange = Boolean(value.from || value.to) && value.tab !== "week";
    const rangeLabel = (() => {
        if (!hasRange) return "";
        const a = value.from ? enDate(keyDate(value.from)) : "…";
        const b = value.to ? enDate(keyDate(value.to)) : "…";
        return value.from === value.to ? a : `${a} – ${b}`;
    })();

    const controls = (
        <>
            <label className="relative block min-w-0 flex-1 sm:w-52 sm:flex-none">
                <span className="sr-only">Search programs</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search…"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
                {q && (
                    <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                            setQ("");
                            onChange({ q: "" });
                        }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </label>

            <Dropdown
                label="Category"
                allLabel="All categories"
                value={value.categoryId}
                onChange={(categoryId) => onChange({ categoryId })}
                groups={[
                    {
                        options: categories.map((c) => ({ value: c.id, label: c.name, color: c.color || "#64748b" })),
                    },
                ]}
            />

            <Dropdown
                label="Batch"
                allLabel="All batches"
                value={value.batchId}
                onChange={(batchId) => onChange({ batchId })}
                groups={[
                    { options: activeBatches.map((b) => ({ value: b.id, label: b.name })) },
                    { title: "Finished batches", options: oldBatches.map((b) => ({ value: b.id, label: b.name })) },
                ]}
            />

            <button
                type="button"
                onClick={() => onChange({ mine: !value.mine })}
                aria-pressed={value.mine}
                title="Only programs I'm responsible for or notified about"
                className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
                    value.mine
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                )}
            >
                <User className="h-4 w-4" /> Mine
            </button>
        </>
    );

    return (
        <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
                {/* Tabs */}
                <div className="-mx-0.5 flex min-w-0 flex-1 overflow-x-auto px-0.5 [scrollbar-width:none] lg:flex-none">
                    <div className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Show programs">
                        {BOARD_TABS.map((t) => {
                            const active = value.tab === t.value;
                            const n = counts[t.value];
                            return (
                                <button
                                    key={t.value}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => onChange({ tab: t.value, from: "", to: "" })}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                                        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
                                    )}
                                >
                                    {t.label}
                                    {n !== undefined && (
                                        <span
                                            className={cn(
                                                "min-w-[1.25rem] rounded-full px-1.5 text-center text-xs tabular-nums",
                                                active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200/70 text-slate-500",
                                            )}
                                        >
                                            {n === null ? "·" : n > 499 ? "500+" : n}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Mobile: filters behind a button */}
                <button
                    type="button"
                    onClick={() => setMobileOpen((o) => !o)}
                    aria-expanded={mobileOpen}
                    className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium sm:hidden",
                        activeCount ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600",
                    )}
                >
                    <SlidersHorizontal className="h-4 w-4" /> Filters
                    {activeCount > 0 && <span className="rounded-full bg-emerald-600 px-1.5 text-xs text-white">{activeCount}</span>}
                </button>

                {/* Desktop: inline */}
                <div className="hidden items-center gap-2 sm:ml-auto sm:flex sm:flex-wrap sm:justify-end">{controls}</div>
            </div>

            {mobileOpen && <div className="mt-2 grid gap-2 border-t border-slate-100 pt-2 sm:hidden [&>*]:w-full">{controls}</div>}

            {(hasRange || activeCount > 0) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-1 pt-2 text-xs">
                    {hasRange && (
                        <FilterChip label={`Dates: ${rangeLabel}`} onRemove={() => onChange({ from: "", to: "" })} />
                    )}
                    {activeCount > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                setQ("");
                                onChange({ categoryId: "", batchId: "", q: "", mine: false, from: "", to: "" });
                            }}
                            className="ml-auto font-medium text-slate-500 hover:text-slate-800"
                        >
                            Clear filters
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

function FilterChip({ label, onRemove }: { label: string; onRemove(): void }) {
    return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-slate-700">
            {label}
            <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                <X className="h-3 w-3" />
            </button>
        </span>
    );
}

interface Option {
    value: string;
    label: string;
    color?: string;
}

/** Compact single-select dropdown (supports colour dots, which a native select can't). */
function Dropdown({
    label,
    allLabel,
    value,
    onChange,
    groups,
}: {
    label: string;
    allLabel: string;
    value: string;
    onChange(v: string): void;
    groups: { title?: string; options: Option[] }[];
}) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const ref = useDismiss(open, close);
    const all = groups.flatMap((g) => g.options);
    const selected = all.find((o) => o.value === value);

    const pick = (v: string) => {
        setOpen(false);
        onChange(v);
    };

    const row = (o: Option | null) => {
        const v = o?.value ?? "";
        const active = v === value;
        return (
            <button
                key={v || "__all"}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => pick(v)}
                className={cn(
                    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50",
                    active ? "font-medium text-slate-900" : "text-slate-700",
                )}
            >
                {o?.color ? (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: o.color }} />
                ) : groups.some((g) => g.options.some((x) => x.color)) ? (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-300" />
                ) : null}
                <span className="min-w-0 flex-1 truncate">{o?.label ?? allLabel}</span>
                {active && <Check className="h-4 w-4 shrink-0 text-emerald-600" />}
            </button>
        );
    };

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={`${label}: ${selected?.label ?? allLabel}`}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                    "inline-flex h-9 w-full items-center gap-2 rounded-lg border bg-white px-3 text-sm transition-colors sm:w-auto sm:max-w-[12rem]",
                    selected ? "border-emerald-500 text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
            >
                {selected?.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: selected.color }} />}
                <span className="min-w-0 flex-1 truncate text-left">{selected?.label ?? allLabel}</span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
            </button>
            {open && (
                <div
                    role="listbox"
                    aria-label={label}
                    className="absolute right-0 z-40 mt-1 max-h-80 w-60 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg shadow-slate-900/5"
                >
                    {row(null)}
                    {groups.map((g, i) =>
                        g.options.length === 0 ? null : (
                            <div key={i} className={cn(i > 0 && "mt-1 border-t border-slate-100 pt-1")}>
                                {g.title && <p className="px-3 pb-0.5 pt-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">{g.title}</p>}
                                {g.options.map((o) => row(o))}
                            </div>
                        ),
                    )}
                </div>
            )}
        </div>
    );
}
