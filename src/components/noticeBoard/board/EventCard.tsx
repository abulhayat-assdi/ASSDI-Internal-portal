"use client";

import { CheckCircle2, Copy, Link2, ListTodo, MapPin, Paperclip, Pencil, Pin, PinOff, Repeat, Trash2, XCircle } from "lucide-react";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { ActionMenu } from "./Menu";
import { PRIORITY_META, initials, isMeeting, kindOf, phaseOf, rangeText, statusChip } from "./utils";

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
}

const CHIP = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export default function EventCard({ event: e, now, canManage, actions }: Props) {
    const cfg = kindOf(e);
    const color = e.category.color || "#64748b";
    const cancelled = e.status === "cancelled";
    const status = statusChip(e, now);
    const prio = !cancelled ? PRIORITY_META[e.priority] : null;
    const meetingOpen = isMeeting(e) && e.status === "scheduled";
    const phase = phaseOf(e, now);
    // A meeting can be wrapped up once it has started (or is today).
    const showComplete = canManage && meetingOpen && (phase.phase !== "upcoming" || phase.daysUntilStart === 0);

    const showLocation = cfg.location && !!e.location;
    const showLink = !!cfg.link && !!e.onlineLink;
    const people = cfg.responsible ? e.assignees : [];
    const hasDetails = showLocation || showLink || e.batches.length > 0 || people.length > 0 || e.attachments.length > 0 || e.openActionItems > 0;

    return (
        <article
            role="button"
            tabIndex={0}
            aria-label={`${e.title}, ${rangeText(e)}`}
            onClick={() => actions.onOpen(e)}
            onKeyDown={(ev) => {
                if (ev.target !== ev.currentTarget) return;
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    actions.onOpen(e);
                }
            }}
            className={cn(
                "group relative flex cursor-pointer overflow-visible rounded-xl border border-slate-200 bg-white transition hover:border-slate-300 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                cancelled && "bg-slate-50/60",
            )}
        >
            <span className="w-1 shrink-0 rounded-l-xl" style={{ backgroundColor: cancelled ? "#cbd5e1" : color }} aria-hidden />
            <div className="flex min-w-0 flex-1 items-start gap-3 px-3.5 py-3 sm:px-4">
                <div className="min-w-0 flex-1">
                    <h3
                        className={cn(
                            "no-gradient flex items-center gap-1.5 text-[15px] font-semibold leading-snug text-slate-900",
                            cancelled && "text-slate-500 line-through decoration-slate-400",
                        )}
                    >
                        <span className="min-w-0 truncate">{e.title}</span>
                        {e.pinned && <Pin className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" aria-label="Pinned" />}
                        {e.seriesId && <Repeat className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Repeats" />}
                    </h3>

                    {/* Meta line */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-500">
                        <span className="inline-flex items-center gap-1.5 font-medium" style={{ color }}>
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />
                            {e.category.name}
                        </span>
                        <span className="text-slate-300" aria-hidden>·</span>
                        <span className="tabular-nums text-slate-600">{rangeText(e)}</span>
                        <span className={cn(CHIP, status.cls)}>{status.label}</span>
                        {prio && <span className={cn(CHIP, prio.cls)}>{prio.label}</span>}
                    </div>

                    {cancelled && e.cancelReason && <p className="mt-1 text-xs text-red-600">Reason: {e.cancelReason}</p>}

                    {/* Details line — only what this program has */}
                    {hasDetails && !cancelled && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
                            {showLocation && (
                                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                    <span className="truncate">{e.location}</span>
                                </span>
                            )}
                            {showLink && (
                                <a
                                    href={e.onlineLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(ev) => ev.stopPropagation()}
                                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                                >
                                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                                    {cfg.link!.label}
                                </a>
                            )}
                            {e.batches.length > 0 && (
                                <span className="inline-flex flex-wrap gap-1">
                                    {e.batches.slice(0, 3).map((b) => (
                                        <span key={b.id} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                            {b.name}
                                        </span>
                                    ))}
                                    {e.batches.length > 3 && (
                                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-500" title={e.batches.slice(3).map((b) => b.name).join(", ")}>
                                            +{e.batches.length - 3}
                                        </span>
                                    )}
                                </span>
                            )}
                            {people.length > 0 && (
                                <span className="inline-flex items-center" title={`Responsible: ${people.map((a) => a.displayName).join(", ")}`}>
                                    {people.slice(0, 3).map((a, i) => (
                                        <span
                                            key={a.id}
                                            className={cn(
                                                "inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600 ring-2 ring-white",
                                                i > 0 && "-ml-1.5",
                                            )}
                                        >
                                            {initials(a.displayName)}
                                        </span>
                                    ))}
                                    {people.length === 1 && <span className="ml-1.5 text-slate-600">{people[0].displayName}</span>}
                                    {people.length > 3 && <span className="ml-1 text-slate-500">+{people.length - 3}</span>}
                                </span>
                            )}
                            {e.attachments.length > 0 && (
                                <span className="inline-flex items-center gap-0.5" title={`${e.attachments.length} attachment${e.attachments.length === 1 ? "" : "s"}`}>
                                    <Paperclip className="h-3.5 w-3.5 text-slate-400" /> {e.attachments.length}
                                </span>
                            )}
                            {e.openActionItems > 0 && (
                                <span className="inline-flex items-center gap-1 text-amber-700">
                                    <ListTodo className="h-3.5 w-3.5" /> {e.openActionItems} open task{e.openActionItems === 1 ? "" : "s"}
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {canManage && (
                    <div className="flex shrink-0 items-center gap-1" onClick={(ev) => ev.stopPropagation()}>
                        {showComplete && (
                            <button
                                type="button"
                                onClick={() => actions.onComplete(e)}
                                className="hidden items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 sm:inline-flex"
                            >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                            </button>
                        )}
                        <ActionMenu
                            label={`Actions for ${e.title}`}
                            items={[
                                { label: "Edit", icon: <Pencil className="h-4 w-4" />, onSelect: () => actions.onEdit(e) },
                                { label: "Duplicate", icon: <Copy className="h-4 w-4" />, onSelect: () => actions.onDuplicate(e) },
                                {
                                    label: e.pinned ? "Unpin" : "Pin to top",
                                    icon: e.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />,
                                    onSelect: () => actions.onPin(e),
                                },
                                meetingOpen && "divider",
                                meetingOpen && { label: "Mark completed", icon: <CheckCircle2 className="h-4 w-4" />, onSelect: () => actions.onComplete(e) },
                                meetingOpen && { label: "Cancel meeting", icon: <XCircle className="h-4 w-4" />, onSelect: () => actions.onCancel(e) },
                                "divider",
                                { label: "Delete", icon: <Trash2 className="h-4 w-4" />, onSelect: () => actions.onDelete(e), danger: true },
                            ]}
                        />
                    </div>
                )}
            </div>
        </article>
    );
}
