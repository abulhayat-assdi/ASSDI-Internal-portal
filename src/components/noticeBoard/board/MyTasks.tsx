"use client";

import { CheckSquare, Square } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { ActionItemDTO } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { bn, bnDate, dhakaDateKey } from "./utils";

interface Props {
    items: ActionItemDTO[];
    loading: boolean;
    onChanged(items: ActionItemDTO[]): void;
    onOpenEvent(eventId: string): void;
}

export default function MyTasks({ items, loading, onChanged, onOpenEvent }: Props) {
    const [busy, setBusy] = useState<string | null>(null);
    const todayKey = dhakaDateKey(new Date());

    const tick = async (item: ActionItemDTO) => {
        setBusy(item.id);
        try {
            await noticeBoardApi.setActionItemDone(item.id, true);
            onChanged(items.filter((i) => i.id !== item.id));
            toast.success("কাজটি সম্পন্ন হিসেবে চিহ্নিত হয়েছে");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "আপডেট করা যায়নি");
        } finally {
            setBusy(null);
        }
    };

    return (
        <section id="my-tasks" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
                <h2 className="no-gradient flex items-center gap-2 text-base font-semibold text-slate-800">
                    ☑️ আমার কাজ
                </h2>
                {!loading && items.length > 0 && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{bn(items.length)}</span>
                )}
            </div>
            {loading ? (
                <div className="space-y-2">
                    {[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}
                </div>
            ) : items.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">🎉 কোনো খোলা কাজ নেই</p>
            ) : (
                <ul className="space-y-2">
                    {items.map((it) => {
                        const overdue = it.dueDate && it.dueDate < todayKey;
                        return (
                            <li key={it.id} className="flex items-start gap-2 rounded-lg border border-slate-100 p-2 hover:bg-slate-50">
                                <button
                                    type="button"
                                    onClick={() => tick(it)}
                                    disabled={busy === it.id}
                                    aria-label="সম্পন্ন হিসেবে চিহ্নিত করুন"
                                    className="mt-0.5 text-slate-400 hover:text-emerald-600 disabled:opacity-50"
                                >
                                    {busy === it.id ? <CheckSquare className="h-5 w-5 animate-pulse text-emerald-500" /> : <Square className="h-5 w-5" />}
                                </button>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm text-slate-800">{it.task}</p>
                                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                                        {it.eventTitle && (
                                            <button type="button" onClick={() => onOpenEvent(it.eventId)} className="truncate text-emerald-700 hover:underline">
                                                {it.eventTitle}
                                            </button>
                                        )}
                                        {it.dueDate && (
                                            <span className={cn(overdue && "font-semibold text-red-600")}>
                                                ⏰ {bnDate(new Date(`${it.dueDate}T00:00:00+06:00`))}{overdue && " (মেয়াদ পেরিয়েছে)"}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
