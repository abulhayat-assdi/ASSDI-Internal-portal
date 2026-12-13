"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { StaffDTO } from "@/lib/noticeBoard/types";

export const inputCls =
    "w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 disabled:bg-slate-50 disabled:text-slate-400";
/** inputCls without w-full, for inputs that set their own width (cn does not merge classes). */
export const inputClsFixed = inputCls.replace("w-full ", "");
export const labelCls = "block text-sm font-medium text-slate-700 mb-1";
export const btnPrimary =
    "inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
export const btnSecondary =
    "inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
export const btnDanger =
    "inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

export function errMsg(e: unknown, fallback = "কিছু একটা সমস্যা হয়েছে, আবার চেষ্টা করুন।"): string {
    return e instanceof Error && e.message ? e.message : fallback;
}

/** Modal that becomes a full-screen sheet on mobile. Header and footer stay put, body scrolls. */
export function EditorModal({
    open,
    onClose,
    title,
    subtitle,
    children,
    footer,
    size = "lg",
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: React.ReactNode;
    children: React.ReactNode;
    footer?: React.ReactNode;
    size?: "md" | "lg" | "xl";
}) {
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") closeRef.current();
        };
        document.addEventListener("keydown", onKey);
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = prev;
        };
    }, [open]);

    if (!open) return null;
    return (
        <div
            className="fixed inset-0 z-[60] bg-slate-900/50 flex sm:items-center justify-center sm:p-4"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div
                className={cn(
                    "bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:rounded-2xl shadow-xl flex flex-col",
                    size === "md" ? "sm:max-w-lg" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-4xl"
                )}
            >
                <div className="shrink-0 border-b border-slate-100 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="font-semibold text-slate-800 truncate">{title}</h2>
                        {subtitle && <div className="text-xs text-slate-500 truncate">{subtitle}</div>}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-9 w-9 shrink-0 rounded-full hover:bg-slate-100 text-slate-500 flex items-center justify-center"
                        aria-label="বন্ধ করুন"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">{children}</div>
                {footer && (
                    <div className="shrink-0 border-t border-slate-100 px-4 sm:px-6 py-3 bg-slate-50/80 sm:rounded-b-2xl">{footer}</div>
                )}
            </div>
        </div>
    );
}

export function Switch({
    checked,
    onChange,
    label,
    disabled,
    className,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: React.ReactNode;
    disabled?: boolean;
    className?: string;
}) {
    return (
        <label className={cn("flex items-center gap-3 select-none", disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer", className)}>
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                disabled={disabled}
                onClick={() => onChange(!checked)}
                className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1",
                    checked ? "bg-brand-600" : "bg-slate-300"
                )}
            >
                <span
                    className={cn(
                        "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                        checked && "translate-x-5"
                    )}
                />
            </button>
            <span className="text-sm text-slate-700">{label}</span>
        </label>
    );
}

export function Spinner({ className }: { className?: string }) {
    return <span className={cn("inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin", className)} />;
}

/** Closes a popover when clicking outside `ref`. */
export function useOutsideClose(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
    const closeRef = useRef(close);
    closeRef.current = close;
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                closeRef.current();
            }
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [ref, open]);
}

let staffCache: Promise<StaffDTO[]> | null = null;

/** Course staff for pickers (cached for the page's lifetime; failures are retried next time). */
export function useStaff(enabled = true) {
    const [staff, setStaff] = useState<StaffDTO[]>([]);
    const [loading, setLoading] = useState(enabled);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        if (!staffCache) {
            staffCache = noticeBoardApi.staff().then((r) => r.staff);
            staffCache.catch(() => {
                staffCache = null;
            });
        }
        setLoading(true);
        staffCache
            .then((s) => {
                if (alive) {
                    setStaff(s);
                    setError(null);
                }
            })
            .catch((e) => alive && setError(errMsg(e)))
            .finally(() => alive && setLoading(false));
        return () => {
            alive = false;
        };
    }, [enabled]);

    return { staff, loading, error };
}

export interface ChipOption {
    id: string;
    label: string;
    sub?: string;
    muted?: boolean;
}

/** Selected items as removable chips + a searchable dropdown to add more. */
export function ChipMultiSelect({
    options,
    value,
    onChange,
    placeholder = "বাছাই করুন",
    emptyText = "কিছু পাওয়া যায়নি",
    disabled,
}: {
    options: ChipOption[];
    value: string[];
    onChange: (ids: string[]) => void;
    placeholder?: string;
    emptyText?: string;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const ref = useRef<HTMLDivElement>(null);
    useOutsideClose(ref, open, () => setOpen(false));

    const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
    const filtered = useMemo(() => {
        const s = q.trim().toLowerCase();
        return options.filter((o) => !s || o.label.toLowerCase().includes(s) || (o.sub ?? "").toLowerCase().includes(s));
    }, [options, q]);

    const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

    return (
        <div ref={ref} className="relative">
            <div
                className={cn(
                    "min-h-[42px] w-full flex flex-wrap items-center gap-1.5 px-2 py-1.5 border border-slate-300 rounded-lg bg-white",
                    disabled ? "bg-slate-50" : "cursor-pointer"
                )}
                onClick={() => !disabled && setOpen((o) => !o)}
            >
                {value.length === 0 && <span className="px-1 text-sm text-slate-400">{placeholder}</span>}
                {value.map((id) => (
                    <span key={id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-brand-50 text-brand-800 text-xs font-medium border border-brand-200">
                        {byId.get(id)?.label ?? "…"}
                        {!disabled && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    toggle(id);
                                }}
                                className="h-4 w-4 rounded-full hover:bg-brand-200 flex items-center justify-center"
                                aria-label="বাদ দিন"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        )}
                    </span>
                ))}
                <ChevronDown className="w-4 h-4 text-slate-400 ml-auto shrink-0" />
            </div>
            {open && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg">
                    <div className="p-2 border-b border-slate-100 relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="খুঁজুন…" className={cn(inputCls, "pl-8 py-1.5")} />
                    </div>
                    <ul className="max-h-60 overflow-y-auto py-1">
                        {filtered.length === 0 && <li className="px-3 py-2 text-sm text-slate-400">{emptyText}</li>}
                        {filtered.map((o) => {
                            const on = value.includes(o.id);
                            return (
                                <li key={o.id}>
                                    <button
                                        type="button"
                                        onClick={() => toggle(o.id)}
                                        className={cn("w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50", o.muted && !on && "text-slate-400")}
                                    >
                                        <span className={cn("h-4 w-4 shrink-0 rounded border flex items-center justify-center", on ? "bg-brand-600 border-brand-600 text-white" : "border-slate-300")}>
                                            {on && <Check className="w-3 h-3" />}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate">{o.label}</span>
                                        {o.sub && <span className="text-xs text-slate-400 truncate">{o.sub}</span>}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}
