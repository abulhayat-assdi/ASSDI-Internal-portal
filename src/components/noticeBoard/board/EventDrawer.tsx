"use client";

import { kindConfig } from "@/lib/noticeBoard/kinds";
import { AnimatePresence, motion } from "framer-motion";
import {
    CalendarPlus, CheckCircle2, CheckSquare, ChevronDown, ClipboardCopy, Copy, Download, Link2, Mail, MapPin, MessageCircle,
    Pencil, Pin, PinOff, RotateCcw, Square, Trash2, X, XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { MinutesEditor } from "@/components/noticeBoard/editors/CompleteMeetingModal";
import type { ActionItemDTO, NoticeEventDTO, NoticeEventDetailDTO } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { ActionMenu } from "./Menu";
import {
    PRIORITY_META, enDate, enDateTime, fieldLabel, fileSize, historyChanges, historyLabel, initials, isMeeting, keyDate,
    kindOf, rangeText, shareText, statusChip,
} from "./utils";

const RICH_CLS =
    "nb-rich text-sm leading-relaxed text-slate-700 [&_a]:text-blue-600 [&_a]:underline [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5";

const CHIP = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export interface DrawerActions {
    onEdit(e: NoticeEventDTO): void;
    onDuplicate(e: NoticeEventDTO): void;
    onPin(e: NoticeEventDTO): void;
    onDelete(e: NoticeEventDTO): void;
    onComplete(e: NoticeEventDTO): void;
    onCancel(e: NoticeEventDTO): void;
    onReopen(e: NoticeEventDTO): void;
    onActionItemChanged(): void;
    onMinutesSaved(e: NoticeEventDTO): void;
}

interface Props {
    eventId: string | null;
    meta: NoticeBoardMeta;
    /** Bump to refetch after an edit made elsewhere. */
    refreshKey: number;
    onClose(): void;
    actions: DrawerActions;
    /** A modal is open on top — Escape belongs to it, not the drawer. */
    suspendEscape?: boolean;
}

export default function EventDrawer({ eventId, meta, refreshKey, onClose, actions, suspendEscape }: Props) {
    const [event, setEvent] = useState<NoticeEventDetailDTO | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const load = useCallback(async (id: string) => {
        setLoading(true);
        setError("");
        try {
            const { event } = await noticeBoardApi.getEvent(id);
            setEvent(event);
        } catch (e) {
            setEvent(null);
            setError(e instanceof Error && e.message ? e.message : "Couldn't load this program.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (eventId) load(eventId);
        else setEvent(null);
    }, [eventId, refreshKey, load]);

    useEffect(() => {
        if (!eventId || suspendEscape) return;
        const esc = (ev: KeyboardEvent) => ev.key === "Escape" && onClose();
        document.addEventListener("keydown", esc);
        return () => document.removeEventListener("keydown", esc);
    }, [eventId, onClose, suspendEscape]);

    useEffect(() => {
        if (!eventId) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = prev;
        };
    }, [eventId]);

    const shown = event && event.id === eventId ? event : null;

    return (
        <AnimatePresence>
            {eventId && (
                <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-label="Program details">
                    <motion.div
                        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                    />
                    <motion.aside
                        className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col bg-white shadow-2xl"
                        initial={{ x: "100%" }}
                        animate={{ x: 0 }}
                        exit={{ x: "100%" }}
                        transition={{ type: "tween", duration: 0.22 }}
                    >
                        {shown ? (
                            <DrawerContent
                                event={shown}
                                meta={meta}
                                actions={actions}
                                onClose={onClose}
                                onItemChanged={(item) => {
                                    setEvent((ev) => ev && { ...ev, actionItems: ev.actionItems.map((i) => (i.id === item.id ? item : i)) });
                                    actions.onActionItemChanged();
                                }}
                            />
                        ) : (
                            <>
                                <div className="flex items-center justify-end border-b border-slate-100 px-4 py-3">
                                    <CloseBtn onClose={onClose} />
                                </div>
                                <div className="flex-1 overflow-y-auto">
                                    {error && !loading ? (
                                        <div className="p-10 text-center">
                                            <p className="text-sm text-red-600">{error}</p>
                                            <button type="button" onClick={() => eventId && load(eventId)} className="mt-3 text-sm font-medium text-emerald-700 hover:underline">
                                                Try again
                                            </button>
                                        </div>
                                    ) : (
                                        <DrawerSkeleton />
                                    )}
                                </div>
                            </>
                        )}
                    </motion.aside>
                </div>
            )}
        </AnimatePresence>
    );
}

function CloseBtn({ onClose }: { onClose(): void }) {
    return (
        <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            <X className="h-5 w-5" />
        </button>
    );
}

function DrawerContent({
    event: e,
    meta,
    actions,
    onClose,
    onItemChanged,
}: {
    event: NoticeEventDetailDTO;
    meta: NoticeBoardMeta;
    actions: DrawerActions;
    onClose(): void;
    onItemChanged(item: ActionItemDTO): void;
}) {
    const canManage = meta.canManage;
    const cfg = kindOf(e);
    const meeting = isMeeting(e);
    const color = e.category.color || "#64748b";
    const status = statusChip(e, new Date());
    const prio = e.status !== "cancelled" ? PRIORITY_META[e.priority] : null;
    const cancelled = e.status === "cancelled";
    const completed = e.status === "completed";
    const scheduledMeeting = meeting && e.status === "scheduled";

    const [busyItem, setBusyItem] = useState<string | null>(null);
    const [showHistory, setShowHistory] = useState(false);
    const [editingMinutes, setEditingMinutes] = useState(false);

    const link = typeof window !== "undefined" ? `${window.location.origin}/dashboard/notice-board?event=${e.id}` : undefined;

    const shareWhatsApp = () => {
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText(e, link))}`, "_blank", "noopener,noreferrer");
    };
    const copyText = async () => {
        try {
            await navigator.clipboard.writeText(shareText(e, link));
            toast.success("Copied to clipboard");
        } catch {
            toast.error("Couldn't copy");
        }
    };

    const toggleItem = async (item: ActionItemDTO) => {
        setBusyItem(item.id);
        try {
            const { item: updated } = await noticeBoardApi.setActionItemDone(item.id, !item.done);
            onItemChanged({ ...item, ...updated });
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "Couldn't update the task");
        } finally {
            setBusyItem(null);
        }
    };

    const showLocation = cfg.location && !!e.location;
    const showLink = !!cfg.link && !!e.onlineLink;
    const people = cfg.responsible ? e.assignees : [];
    const showMinutesBlock = meeting || !!e.minutes || e.actionItems.length > 0;
    const openItems = e.actionItems.filter((i) => !i.done).length;

    return (
        <>
            {/* Top bar: actions */}
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
                {canManage && (
                    <button
                        type="button"
                        onClick={() => actions.onEdit(e)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                )}
                {canManage && scheduledMeeting && (
                    <button
                        type="button"
                        onClick={() => actions.onComplete(e)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"
                    >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                    </button>
                )}
                {canManage && (completed || cancelled) && (
                    <button
                        type="button"
                        onClick={() => actions.onReopen(e)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                        <RotateCcw className="h-3.5 w-3.5" /> Reopen
                    </button>
                )}
                <ActionMenu
                    align="left"
                    width="w-56"
                    items={[
                        canManage && { label: "Duplicate", icon: <Copy className="h-4 w-4" />, onSelect: () => actions.onDuplicate(e) },
                        canManage && {
                            label: e.pinned ? "Unpin" : "Pin to top",
                            icon: e.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />,
                            onSelect: () => actions.onPin(e),
                        },
                        canManage && scheduledMeeting && { label: "Cancel meeting", icon: <XCircle className="h-4 w-4" />, onSelect: () => actions.onCancel(e) },
                        "divider",
                        { label: "Add to calendar", icon: <CalendarPlus className="h-4 w-4" />, href: noticeBoardApi.icsUrl(e.id) },
                        { label: "Share on WhatsApp", icon: <MessageCircle className="h-4 w-4" />, onSelect: shareWhatsApp },
                        { label: "Copy as text", icon: <ClipboardCopy className="h-4 w-4" />, onSelect: copyText },
                        canManage && "divider",
                        canManage && { label: "Delete", icon: <Trash2 className="h-4 w-4" />, onSelect: () => actions.onDelete(e), danger: true },
                    ]}
                />
                <div className="ml-auto">
                    <CloseBtn onClose={onClose} />
                </div>
            </div>

            <div className="flex-1 overflow-y-auto">
                {/* Title */}
                <div className="px-5 pb-4 pt-5 sm:px-6">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium" style={{ color }}>
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />
                            {e.category.name}
                        </span>
                        <span className={cn(CHIP, status.cls)}>{status.label}</span>
                        {prio && <span className={cn(CHIP, prio.cls)}>{prio.label}</span>}
                        {e.pinned && (
                            <span className="inline-flex items-center gap-1 text-amber-600">
                                <Pin className="h-3 w-3 fill-amber-400" /> Pinned
                            </span>
                        )}
                    </div>
                    <h2
                        className={cn(
                            "no-gradient mt-2 text-xl font-semibold leading-snug text-slate-900",
                            cancelled && "text-slate-500 line-through decoration-slate-400",
                        )}
                    >
                        {e.title}
                    </h2>
                    {cancelled && e.cancelReason && (
                        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                            <span className="font-medium">Cancelled:</span> {e.cancelReason}
                        </p>
                    )}
                </div>

                <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {/* When */}
                    <Row label="When">
                        <p className="text-slate-800">
                            {rangeText(e)}
                            {e.allDay && <span className="ml-1.5 text-xs text-slate-400">All day</span>}
                        </p>
                        {e.series && (
                            <p className="mt-0.5 text-xs text-slate-500">
                                Repeats {e.series.interval > 1 ? `every ${e.series.interval} ${e.series.frequency === "weekly" ? "weeks" : "months"}` : e.series.frequency}
                                {` until ${enDate(keyDate(e.series.untilDate), true)}`}
                            </p>
                        )}
                    </Row>

                    {/* Where */}
                    {(showLocation || showLink) && (
                        <Row label={kindConfig(e.category.kind).location ? "Where" : "Link"}>
                            {showLocation && (
                                <p className="flex items-start gap-1.5 text-slate-800">
                                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {e.location}
                                </p>
                            )}
                            {showLink && (
                                <a
                                    href={e.onlineLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn("flex items-start gap-1.5 text-blue-600 hover:underline", showLocation && "mt-1.5")}
                                >
                                    <Link2 className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span className="min-w-0">
                                        <span className="font-medium">{cfg.link!.label}</span>
                                        <span className="block break-all text-xs text-slate-500">{e.onlineLink}</span>
                                    </span>
                                </a>
                            )}
                        </Row>
                    )}

                    {/* Batches */}
                    {e.batches.length > 0 && (
                        <Row label="Batches">
                            <div className="flex flex-wrap gap-1.5">
                                {e.batches.map((b) => (
                                    <span key={b.id} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{b.name}</span>
                                ))}
                            </div>
                        </Row>
                    )}

                    {/* Responsible */}
                    {people.length > 0 && (
                        <Row label="Responsible">
                            <ul className="flex flex-wrap gap-x-4 gap-y-2">
                                {people.map((a) => (
                                    <li key={a.id} className="inline-flex items-center gap-2 text-slate-800">
                                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
                                            {initials(a.displayName)}
                                        </span>
                                        {a.displayName}
                                        {a.id === meta.me.id && <span className="text-xs text-slate-400">(you)</span>}
                                    </li>
                                ))}
                            </ul>
                        </Row>
                    )}

                    {/* Description */}
                    {e.description && (
                        <Block title="Description">
                            {/* Description is sanitized on write by the API. */}
                            <div className={RICH_CLS} dangerouslySetInnerHTML={{ __html: e.description }} />
                        </Block>
                    )}

                    {/* Attachments */}
                    {e.attachments.length > 0 && (
                        <Block title="Attachments" count={e.attachments.length}>
                            <ul className="space-y-1.5">
                                {e.attachments.map((a) => (
                                    <li key={a.id}>
                                        <a
                                            href={a.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-sm transition-colors hover:bg-slate-50"
                                        >
                                            <Download className="h-4 w-4 shrink-0 text-slate-400" />
                                            <span className="min-w-0 flex-1 truncate text-slate-800">{a.fileName}</span>
                                            <span className="shrink-0 text-xs text-slate-400">{fileSize(a.size)}</span>
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        </Block>
                    )}

                    {/* Minutes & action items */}
                    {showMinutesBlock && (completed || e.minutes || e.actionItems.length > 0 || editingMinutes) && (
                        <Block
                            title="Minutes & action items"
                            action={
                                canManage && meeting && completed && !editingMinutes ? (
                                    <button type="button" onClick={() => setEditingMinutes(true)} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                                        <Pencil className="h-3 w-3" /> {e.minutes ? "Edit minutes" : "Add minutes"}
                                    </button>
                                ) : null
                            }
                        >
                            {editingMinutes ? (
                                <MinutesEditor
                                    event={e}
                                    mode="save"
                                    onSaved={(saved) => {
                                        setEditingMinutes(false);
                                        actions.onMinutesSaved(saved);
                                    }}
                                    onCancel={() => setEditingMinutes(false)}
                                />
                            ) : (
                                <div className="space-y-4">
                                    {e.minutes ? (
                                        <div className="space-y-3">
                                            {e.minutes.discussion && (
                                                <div>
                                                    <p className="mb-1 text-xs font-medium text-slate-500">Discussion</p>
                                                    {/* Minutes are sanitized on write by the API. */}
                                                    <div className={RICH_CLS} dangerouslySetInnerHTML={{ __html: e.minutes.discussion }} />
                                                </div>
                                            )}
                                            {e.minutes.decisions && (
                                                <div>
                                                    <p className="mb-1 text-xs font-medium text-slate-500">Decisions</p>
                                                    <div className={RICH_CLS} dangerouslySetInnerHTML={{ __html: e.minutes.decisions }} />
                                                </div>
                                            )}
                                            <p className="text-xs text-slate-400">
                                                Recorded by {e.minutes.recordedByName || "—"} · {enDateTime(e.minutes.updatedAt)}
                                                {e.minutes.emailedAt && ` · Emailed ${enDateTime(e.minutes.emailedAt)}`}
                                            </p>
                                        </div>
                                    ) : (
                                        completed && <p className="text-sm text-slate-400">No minutes recorded.</p>
                                    )}

                                    {e.actionItems.length > 0 && (
                                        <div>
                                            <p className="mb-1.5 text-xs font-medium text-slate-500">
                                                Action items · {openItems} of {e.actionItems.length} open
                                            </p>
                                            <ul className="space-y-1.5">
                                                {e.actionItems.map((it) => {
                                                    const mine = it.assignee?.id === meta.me.id;
                                                    const canTick = canManage || mine;
                                                    return (
                                                        <li
                                                            key={it.id}
                                                            className={cn(
                                                                "flex items-start gap-2.5 rounded-lg border px-3 py-2",
                                                                mine && !it.done ? "border-emerald-200 bg-emerald-50/40" : "border-slate-100",
                                                            )}
                                                        >
                                                            <button
                                                                type="button"
                                                                disabled={!canTick || busyItem === it.id}
                                                                onClick={() => toggleItem(it)}
                                                                aria-label={it.done ? `Mark "${it.task}" as not done` : `Mark "${it.task}" as done`}
                                                                className={cn(
                                                                    "mt-0.5",
                                                                    canTick ? "hover:text-emerald-600" : "cursor-not-allowed opacity-50",
                                                                    it.done ? "text-emerald-600" : "text-slate-400",
                                                                )}
                                                            >
                                                                {it.done ? <CheckSquare className="h-[18px] w-[18px]" /> : <Square className="h-[18px] w-[18px]" />}
                                                            </button>
                                                            <div className="min-w-0 flex-1">
                                                                <p className={cn("text-sm", it.done ? "text-slate-400 line-through" : "text-slate-800")}>{it.task}</p>
                                                                <p className="text-xs text-slate-500">
                                                                    {it.assignee ? `${it.assignee.displayName}${mine ? " (you)" : ""}` : "Unassigned"}
                                                                    {it.dueDate && ` · Due ${enDate(keyDate(it.dueDate))}`}
                                                                </p>
                                                            </div>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            )}
                        </Block>
                    )}

                    {/* Recipients (managers) */}
                    {canManage && (
                        <Block title="Email recipients" count={e.emailEnabled ? e.recipients.length || e.recipientCount : undefined}>
                            {!e.emailEnabled ? (
                                <p className="flex items-center gap-1.5 text-sm text-slate-400">
                                    <Mail className="h-4 w-4" /> Email is off for this program
                                </p>
                            ) : e.recipients.length ? (
                                <div className="flex flex-wrap gap-1.5">
                                    {e.recipients.map((r) => (
                                        <span key={r.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{r.displayName}</span>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-sm text-slate-400">No recipients</p>
                            )}
                        </Block>
                    )}

                    {/* History */}
                    {e.history.length > 0 && (
                        <div className="px-5 py-3 sm:px-6">
                            <button
                                type="button"
                                onClick={() => setShowHistory((s) => !s)}
                                aria-expanded={showHistory}
                                className="flex w-full items-center gap-2 text-left text-sm font-medium text-slate-600 hover:text-slate-900"
                            >
                                History
                                <span className="text-xs font-normal text-slate-400">{e.history.length}</span>
                                <ChevronDown className={cn("ml-auto h-4 w-4 text-slate-400 transition-transform", showHistory && "rotate-180")} />
                            </button>
                            {showHistory && (
                                <ol className="relative mt-3 space-y-3 border-l border-slate-200 pl-4">
                                    {e.history.map((h) => {
                                        const rows = historyChanges(h.changes);
                                        return (
                                            <li key={h.id} className="relative text-sm">
                                                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-slate-300" aria-hidden />
                                                <p className="text-slate-800">
                                                    <span className="font-medium">{historyLabel(h.action)}</span>
                                                    <span className="text-slate-500"> · {h.actorName || "—"}</span>
                                                </p>
                                                <p className="text-xs text-slate-400">{enDateTime(h.createdAt)}</p>
                                                {rows.length > 0 && (
                                                    <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                                                        {rows.map((r) => (
                                                            <li key={r.field}>
                                                                <span className="text-slate-500">{fieldLabel(r.field)}:</span>{" "}
                                                                {r.from !== undefined && (
                                                                    <>
                                                                        <span className="line-through decoration-slate-400">{r.from}</span> →{" "}
                                                                    </>
                                                                )}
                                                                <span className="font-medium">{r.to}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ol>
                            )}
                        </div>
                    )}
                </div>

                <div className="space-y-0.5 border-t border-slate-100 px-5 py-4 text-xs text-slate-400 sm:px-6">
                    <p>Created by {e.createdByName || "—"} · {enDateTime(e.createdAt)}</p>
                    {e.updatedByName && e.updatedAt !== e.createdAt && <p>Last updated by {e.updatedByName} · {enDateTime(e.updatedAt)}</p>}
                </div>
            </div>
        </>
    );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="grid grid-cols-[6.5rem_1fr] gap-3 px-5 py-3 text-sm sm:px-6">
            <p className="pt-px text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

function Block({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="px-5 py-4 sm:px-6">
            <div className="mb-2 flex items-center gap-2">
                <h3 className="no-gradient text-xs font-medium uppercase tracking-wide text-slate-400">{title}</h3>
                {count !== undefined && <span className="text-xs text-slate-400">· {count}</span>}
                {action && <div className="ml-auto">{action}</div>}
            </div>
            {children}
        </section>
    );
}

function DrawerSkeleton() {
    return (
        <div className="space-y-4 p-6" aria-busy="true" aria-label="Loading">
            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
            <div className="h-6 w-3/4 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
            <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
        </div>
    );
}
