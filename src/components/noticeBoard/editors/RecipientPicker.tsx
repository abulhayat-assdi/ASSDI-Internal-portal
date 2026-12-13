"use client";

import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Mail, Search, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { toBnDigits } from "@/lib/noticeBoard/time";
import type { StaffDTO } from "@/lib/noticeBoard/types";
import { Spinner, Switch, inputCls, useOutsideClose } from "./shared";

/**
 * Staff email-recipient picker: a trigger showing "২৪ জনের মধ্যে ২২ জন" that
 * opens a searchable checklist with select-all / select-none.
 */
export function RecipientPicker({
    staff,
    value,
    onChange,
    loading,
    disabled,
}: {
    staff: StaffDTO[];
    value: string[];
    onChange: (ids: string[]) => void;
    loading?: boolean;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const ref = useRef<HTMLDivElement>(null);
    useOutsideClose(ref, open, () => setOpen(false));

    const selected = useMemo(() => new Set(value), [value]);
    const selectedCount = staff.filter((s) => selected.has(s.id)).length;
    const filtered = useMemo(() => {
        const s = q.trim().toLowerCase();
        if (!s) return staff;
        return staff.filter(
            (p) => p.displayName.toLowerCase().includes(s) || p.email.toLowerCase().includes(s) || p.roleLabel.toLowerCase().includes(s)
        );
    }, [staff, q]);

    const toggle = (id: string) => onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    const selectAll = () => {
        // When searching, "select all" adds the visible matches; otherwise everyone.
        const ids = new Set(value);
        for (const p of filtered) ids.add(p.id);
        onChange([...ids]);
    };
    const selectNone = () => {
        if (!q.trim()) return onChange([]);
        const drop = new Set(filtered.map((p) => p.id));
        onChange(value.filter((v) => !drop.has(v)));
    };

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                disabled={disabled || loading}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                    "w-full flex items-center gap-2 px-3 py-2 border rounded-lg bg-white text-sm text-left",
                    selectedCount === 0 && !loading ? "border-amber-400" : "border-slate-300",
                    "disabled:bg-slate-50 disabled:cursor-not-allowed"
                )}
            >
                <Users className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="flex-1 min-w-0 truncate text-slate-700">
                    {loading ? (
                        <span className="inline-flex items-center gap-2 text-slate-400">
                            <Spinner className="w-3.5 h-3.5" /> স্টাফ তালিকা লোড হচ্ছে…
                        </span>
                    ) : (
                        <>
                            প্রাপক: <b>{toBnDigits(staff.length)} জনের মধ্যে {toBnDigits(selectedCount)} জন</b>
                        </>
                    )}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
            {!loading && selectedCount === 0 && <p className="mt-1 text-xs text-amber-700">কোনো প্রাপক বাছাই করা হয়নি — কাউকে ইমেইল যাবে না।</p>}

            {open && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg">
                    <div className="p-2 border-b border-slate-100 space-y-2">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                                autoFocus
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                placeholder="নাম, ইমেইল বা ভূমিকা দিয়ে খুঁজুন…"
                                className={cn(inputCls, "pl-8 py-1.5")}
                            />
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                            <button type="button" onClick={selectAll} className="px-2.5 py-1 rounded-md border border-brand-200 bg-brand-50 text-brand-700 font-medium hover:bg-brand-100">
                                সবাই বাছাই
                            </button>
                            <button type="button" onClick={selectNone} className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 font-medium hover:bg-slate-50">
                                সবাই বাদ
                            </button>
                            <span className="ml-auto text-slate-500">
                                {toBnDigits(staff.length)} জনের মধ্যে {toBnDigits(selectedCount)} জন
                            </span>
                        </div>
                    </div>
                    <ul className="max-h-72 overflow-y-auto py-1">
                        {filtered.length === 0 && <li className="px-3 py-3 text-sm text-slate-400 text-center">কাউকে পাওয়া যায়নি</li>}
                        {filtered.map((p) => {
                            const on = selected.has(p.id);
                            return (
                                <li key={p.id}>
                                    <button type="button" onClick={() => toggle(p.id)} className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-slate-50">
                                        <span
                                            className={cn(
                                                "mt-0.5 h-4 w-4 shrink-0 rounded border flex items-center justify-center",
                                                on ? "bg-brand-600 border-brand-600 text-white" : "border-slate-300"
                                            )}
                                        >
                                            {on && <Check className="w-3 h-3" />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className={cn("block text-sm truncate", on ? "text-slate-800 font-medium" : "text-slate-500")}>{p.displayName}</span>
                                            <span className="block text-xs text-slate-400 truncate">{p.email || "ইমেইল নেই"}</span>
                                        </span>
                                        <span className="shrink-0 text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{p.roleLabel}</span>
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

/** Email on/off switch + recipient picker + help text, shared by the event form and the template apply form. */
export function EmailRecipientsSection({
    enabled,
    onEnabledChange,
    staff,
    staffLoading,
    recipientIds,
    onRecipientsChange,
    hint = "তৈরি হলে মেইল যাবে, শুরুর ১ ঘণ্টা আগে রিমাইন্ডার যাবে (সময় দেওয়া থাকলে), সময় বদলালে সাথে সাথে মেইল যাবে।",
    label = "এই নোটিশের জন্য ইমেইল ও রিমাইন্ডার চালু রাখুন",
}: {
    enabled: boolean;
    onEnabledChange: (v: boolean) => void;
    staff: StaffDTO[];
    staffLoading?: boolean;
    recipientIds: string[];
    onRecipientsChange: (ids: string[]) => void;
    hint?: string;
    label?: string;
}) {
    return (
        <div className={cn("rounded-xl border p-3 space-y-3", enabled ? "border-brand-200 bg-brand-50/40" : "border-slate-200 bg-slate-50/60")}>
            <Switch
                checked={enabled}
                onChange={onEnabledChange}
                label={
                    <span className="inline-flex items-center gap-1.5 font-medium">
                        <Mail className="w-4 h-4 text-slate-500" /> {label}
                    </span>
                }
            />
            {enabled && (
                <>
                    <RecipientPicker staff={staff} value={recipientIds} onChange={onRecipientsChange} loading={staffLoading} />
                    <p className="text-xs text-slate-500 leading-relaxed">{hint}</p>
                </>
            )}
        </div>
    );
}
