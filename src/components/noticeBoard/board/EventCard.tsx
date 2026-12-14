"use client";

import { CheckCircle2, Copy, MoreVertical, Pencil, Pin, PinOff, Repeat, Trash2, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import { bnPhaseLabel } from "@/lib/noticeBoard/time";
import { cn } from "@/lib/utils";
import { PRIORITY_META, bn, isMeeting, phaseChipClass, phaseOf, rangeText, tint } from "./utils";

export interface EventCardActions {
    onOpen(e: NoticeEventDTO): void;
    onEdit(e: NoticeEventDTO): void;
    onDuplicate(e: NoticeEventDTO): void;
    onPin(e: NoticeEventDTO): void;
    onDelete(e: NoticeEventDTO): void;
    onComplete(e: NoticeEventDTO): void;
    onCancel(e: NoticeEventDTO): void;
}

interface Props {
    event: NoticeEventDTO;
    now: Date;
    canManage: boolean;
    actions: EventCardActions;
    compact?: boolean;
}

export default function EventCard({ event: e, now, canManage, actions, compact }: Props) {
    const phase = phaseOf(e, now);
    const color = e.category.color || "#64748b";
    const cancelled = e.status === "cancelled";
    const completed = e.status === "completed";
    const prio = PRIORITY_META[e.priority];
    const meetingOpen = isMeeting(e) && e.status === "scheduled";

    return (
        <div
            role="button"
            tabIndex={0}
            onClick={() => actions.onOpen(e)}
            onKeyDown={(ev) => {
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    actions.onOpen(e);
                }
            }}
            className={cn(
                "group relative flex rounded-xl border bg-white shadow-sm transition hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer",
                e.priority === "urgent" && !cancelled ? "border-red-200" : "border-slate-200",
                cancelled && "opacity-75",
            )}
        >
            <div className="w-1.5 shrink-0 rounded-l-xl" style={{ backgroundColor: color }} aria-hidden />
            <div className="min-w-0 flex-1 p-3 sm:p-4">
                <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                                style={{ backgroundColor: tint(color, 14), color }}
                            >
                                <span aria-hidden>{e.category.icon}</span>
                                {e.category.name}
                            </span>
                            {e.pinned && (
                                <span className="inline-flex items-center gap-0.5 text-amber-600" title="পিন করা">
                                    <Pin className="h-3 w-3" /> পিন
                                </span>
                            )}
                            {e.seriesId && (
                                <span className="inline-flex items-center text-slate-500" title="পুনরাবৃত্ত প্রোগ্রাম">
                                    <Repeat className="h-3.5 w-3.5" />
                                </span>
                            )}
                            {prio && !cancelled && (
                                <span className={cn("rounded-full border px-2 py-0.5 font-semibold", prio.cls)}>{prio.label}</span>
                            )}
                            {completed && (
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">✅ সম্পন্ন</span>
                            )}
                            {cancelled && (
                                <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-semibold text-red-700">❌ বাতিল</span>
                            )}
                            {!cancelled && !completed && (
                                <span className={cn("rounded-full border px-2 py-0.5 font-medium", phaseChipClass(phase))}>
                                    {bnPhaseLabel(phase)}
                                </span>
                            )}
                        </div>

                        <h3
                            className={cn(
                                "no-gradient mt-1.5 text-[15px] font-semibold leading-snug text-slate-900 sm:text-base",
                                cancelled && "line-through decoration-red-400 text-slate-500",
                            )}
                        >
                            {e.title}
                        </h3>
                        {cancelled && e.cancelReason && (
                            <p className="mt-0.5 text-xs text-red-600">কারণ: {e.cancelReason}</p>
                        )}

                        <p className="mt-1 text-sm text-slate-600">🗓️ {rangeText(e)}</p>

                        {e.batches.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                                {e.batches.map((b) => (
                                    <span key={b.id} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                                        🎓 {b.name}
                                    </span>
                                ))}
                            </div>
                        )}

                        {!compact && (
                            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                                {e.location && <span className="max-w-full truncate">📍 {e.location}</span>}
                                {e.onlineLink && (
                                    <a
                                        href={e.onlineLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(ev) => ev.stopPropagation()}
                                        className="text-blue-600 hover:underline"
                                    >
                                        🔗 অনলাইন লিংক
                                    </a>
                                )}
                                {e.assignees.length > 0 && (
                                    <span className="max-w-full truncate">👤 {e.assignees.map((a) => a.displayName).join(", ")}</span>
                                )}
                                {e.attachments.length > 0 && <span>📎 {bn(e.attachments.length)}</span>}
                                {e.openActionItems > 0 && (
                                    <span className="text-amber-700">☑️ {bn(e.openActionItems)}টি কাজ বাকি</span>
                                )}
                            </div>
                        )}
                    </div>

                    {canManage && (
                        <CardMenu
                            event={e}
                            actions={actions}
                        />
                    )}
                </div>

                {canManage && meetingOpen && !compact && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5" onClick={(ev) => ev.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => actions.onComplete(e)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                            <CheckCircle2 className="h-3.5 w-3.5" /> সম্পন্ন
                        </button>
                        <button
                            type="button"
                            onClick={() => actions.onCancel(e)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                            <XCircle className="h-3.5 w-3.5" /> বাতিল
                        </button>
                        <button
                            type="button"
                            onClick={() => actions.onEdit(e)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                            <Pencil className="h-3.5 w-3.5" /> সময় পরিবর্তন
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

function CardMenu({ event: e, actions }: { event: NoticeEventDTO; actions: EventCardActions }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (ev: MouseEvent) => {
            if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false);
        };
        const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", esc);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", esc);
        };
    }, [open]);

    const item = (label: string, icon: React.ReactNode, fn: () => void, danger = false) => (
        <button
            type="button"
            role="menuitem"
            onClick={() => {
                setOpen(false);
                fn();
            }}
            className={cn(
                "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50",
                danger ? "text-red-600" : "text-slate-700",
            )}
        >
            {icon}
            {label}
        </button>
    );

    return (
        <div ref={ref} className="relative shrink-0" onClick={(ev) => ev.stopPropagation()}>
            <button
                type="button"
                aria-label="আরও অপশন"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
                <MoreVertical className="h-4 w-4" />
            </button>
            {open && (
                <div role="menu" className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    {item("এডিট / Adjust", <Pencil className="h-4 w-4" />, () => actions.onEdit(e))}
                    {item("ডুপ্লিকেট", <Copy className="h-4 w-4" />, () => actions.onDuplicate(e))}
                    {item(e.pinned ? "আনপিন" : "পিন করুন", e.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />, () => actions.onPin(e))}
                    {isMeeting(e) && e.status === "scheduled" && (
                        <>
                            {item("সম্পন্ন করুন", <CheckCircle2 className="h-4 w-4" />, () => actions.onComplete(e))}
                            {item("বাতিল করুন", <XCircle className="h-4 w-4" />, () => actions.onCancel(e))}
                        </>
                    )}
                    <div className="my-1 border-t border-slate-100" />
                    {item("মুছুন", <Trash2 className="h-4 w-4" />, () => actions.onDelete(e), true)}
                </div>
            )}
        </div>
    );
}
