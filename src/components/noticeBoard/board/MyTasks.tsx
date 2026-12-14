"use client";

import { CheckSquare, ChevronDown, ListTodo, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { ActionItemDTO } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { dhakaDateKey, enDate, keyDate } from "./utils";

interface Props {
    items: ActionItemDTO[];
    onChanged(items: ActionItemDTO[]): void;
    onOpenEvent(eventId: string): void;
}

const DISMISS_KEY = "nb-my-tasks-dismissed";
const signature = (items: ActionItemDTO[]) => items.map((i) => i.id).sort().join(",");

/**
 * Compact strip shown above the list only while the user has open action items.
 * Dismissing hides it for this session until the set of open items changes.
 */
export default function MyTasks({ items, onChanged, onOpenEvent }: Props) {
    const [busy, setBusy] = useState<string | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [dismissed, setDismissed] = useState<string | null>(null);
    const todayKey = dhakaDateKey(new Date());

    useEffect(() => {
        try {
            setDismissed(sessionStorage.getItem(DISMISS_KEY));
        } catch {
            /* storage unavailable */
        }
        // Dashboard widget links to #my-tasks — open the list straight away.
        if (window.location.hash === "#my-tasks") setExpanded(true);
    }, []);

    if (items.length === 0 || dismissed === signature(items)) return null;

    const overdueCount = items.filter((i) => i.dueDate && i.dueDate < todayKey).length;

    const dismiss = () => {
        const sig = signature(items);
        setDismissed(sig);
        try {
            sessionStorage.setItem(DISMISS_KEY, sig);
        } catch {
            /* storage unavailable */
        }
    };

    const tick = async (item: ActionItemDTO) => {
        setBusy(item.id);
        try {
            await noticeBoardApi.setActionItemDone(item.id, true);
            onChanged(items.filter((i) => i.id !== item.id));
            toast.success("Task marked as done");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Couldn't update the task");
        } finally {
            setBusy(null);
        }
    };

    return (
        <section id="my-tasks" className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/60">
            <div className="flex items-center gap-2 px-3.5 py-2.5">
                <ListTodo className="h-4 w-4 shrink-0 text-amber-600" />
                <button
                    type="button"
                    onClick={() => setExpanded((x) => !x)}
                    aria-expanded={expanded}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                >
                    <span className="font-semibold text-slate-800">My tasks</span>
                    <span className="text-slate-600">
                        {items.length} open action item{items.length === 1 ? "" : "s"}
                        {overdueCount > 0 && <span className="font-medium text-red-600"> · {overdueCount} overdue</span>}
                    </span>
                    <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-slate-500 transition-transform", expanded && "rotate-180")} />
                </button>
                <button type="button" onClick={dismiss} aria-label="Hide my tasks" title="Hide" className="rounded-md p-1 text-slate-400 hover:bg-amber-100 hover:text-slate-700">
                    <X className="h-4 w-4" />
                </button>
            </div>

            {expanded && (
                <ul className="divide-y divide-amber-100 border-t border-amber-200 bg-white">
                    {items.map((it) => {
                        const overdue = !!it.dueDate && it.dueDate < todayKey;
                        return (
                            <li key={it.id} className="flex items-start gap-2.5 px-3.5 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => tick(it)}
                                    disabled={busy === it.id}
                                    aria-label={`Mark "${it.task}" as done`}
                                    className="mt-0.5 text-slate-400 hover:text-emerald-600 disabled:opacity-50"
                                >
                                    {busy === it.id ? <CheckSquare className="h-[18px] w-[18px] animate-pulse text-emerald-500" /> : <Square className="h-[18px] w-[18px]" />}
                                </button>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm text-slate-800">{it.task}</p>
                                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                                        {it.eventTitle && (
                                            <button type="button" onClick={() => onOpenEvent(it.eventId)} className="max-w-full truncate text-emerald-700 hover:underline">
                                                {it.eventTitle}
                                            </button>
                                        )}
                                        {it.dueDate && (
                                            <span className={cn(overdue && "font-medium text-red-600")}>
                                                Due {enDate(keyDate(it.dueDate))}
                                                {overdue && " · overdue"}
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
