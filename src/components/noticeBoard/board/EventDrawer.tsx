"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
    CalendarPlus, CheckCircle2, CheckSquare, ClipboardCopy, Copy, Download, History, Pencil, Pin, PinOff, RotateCcw,
    Square, Trash2, X, XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { MinutesEditor } from "@/components/noticeBoard/editors/CompleteMeetingModal";
import type { ActionItemDTO, NoticeEventDTO, NoticeEventDetailDTO } from "@/lib/noticeBoard/types";
import { bnPhaseLabel } from "@/lib/noticeBoard/time";
import { cn } from "@/lib/utils";
import {
    PRIORITY_META, bn, bnDate, bnDateTime, fieldLabel, fileSize, historyChanges, historyLabel, isMeeting, phaseChipClass,
    phaseOf, rangeText, shareText, tint,
} from "./utils";

const RICH_CLS =
    "nb-rich text-sm leading-relaxed text-slate-700 [&_a]:text-blue-600 [&_a]:underline [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5";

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
            setError(e instanceof Error ? e.message : "প্রোগ্রামটি লোড করা যায়নি");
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

    return (
        <AnimatePresence>
            {eventId && (
                <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-label="প্রোগ্রামের বিস্তারিত">
                    <motion.div
                        className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]"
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
                        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                            <span className="text-sm font-medium text-slate-500">প্রোগ্রামের বিস্তারিত</span>
                            <button type="button" onClick={onClose} aria-label="বন্ধ করুন" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto">
                            {loading && !event ? (
                                <DrawerSkeleton />
                            ) : error ? (
                                <div className="p-8 text-center">
                                    <p className="text-sm text-red-600">{error}</p>
                                    <button type="button" onClick={() => eventId && load(eventId)} className="mt-3 text-sm text-emerald-700 underline">
                                        আবার চেষ্টা করুন
                                    </button>
                                </div>
                            ) : event ? (
                                <DrawerBody
                                    event={event}
                                    meta={meta}
                                    actions={actions}
                                    onItemChanged={(item) => {
                                        setEvent((ev) => ev && { ...ev, actionItems: ev.actionItems.map((i) => (i.id === item.id ? item : i)) });
                                        actions.onActionItemChanged();
                                    }}
                                />
                            ) : null}
                        </div>
                    </motion.aside>
                </div>
            )}
        </AnimatePresence>
    );
}

function DrawerBody({
    event: e,
    meta,
    actions,
    onItemChanged,
}: {
    event: NoticeEventDetailDTO;
    meta: NoticeBoardMeta;
    actions: DrawerActions;
    onItemChanged(item: ActionItemDTO): void;
}) {
    const canManage = meta.canManage;
    const color = e.category.color || "#64748b";
    const phase = phaseOf(e, new Date());
    const prio = PRIORITY_META[e.priority];
    const cancelled = e.status === "cancelled";
    const completed = e.status === "completed";
    const [busyItem, setBusyItem] = useState<string | null>(null);
    const [showHistory, setShowHistory] = useState(false);
    const [editingMinutes, setEditingMinutes] = useState(false);

    const link = typeof window !== "undefined" ? `${window.location.origin}/dashboard/notice-board?event=${e.id}` : undefined;

    const shareWhatsApp = () => {
        const text = shareText(e, link);
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    };
    const copyText = async () => {
        try {
            await navigator.clipboard.writeText(shareText(e, link));
            toast.success("কপি হয়েছে");
        } catch {
            toast.error("কপি করা যায়নি");
        }
    };

    const toggleItem = async (item: ActionItemDTO) => {
        setBusyItem(item.id);
        try {
            const { item: updated } = await noticeBoardApi.setActionItemDone(item.id, !item.done);
            onItemChanged({ ...item, ...updated });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "আপডেট করা যায়নি");
        } finally {
            setBusyItem(null);
        }
    };

    return (
        <div className="space-y-5 p-4 sm:p-5">
            {/* Title block */}
            <div className="rounded-xl border-l-4 p-3" style={{ borderColor: color, backgroundColor: tint(color, 7) }}>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium" style={{ backgroundColor: tint(color, 18), color }}>
                        {e.category.icon} {e.category.name}
                    </span>
                    {e.pinned && <span className="text-amber-600">📌 পিন করা</span>}
                    {e.seriesId && <span className="text-slate-500">🔁 পুনরাবৃত্ত</span>}
                    {prio && <span className={cn("rounded-full border px-2 py-0.5 font-semibold", prio.cls)}>{prio.label}</span>}
                    {completed && <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">✅ সম্পন্ন</span>}
                    {cancelled && <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-semibold text-red-700">❌ বাতিল</span>}
                    {!cancelled && !completed && (
                        <span className={cn("rounded-full border px-2 py-0.5 font-medium", phaseChipClass(phase))}>{bnPhaseLabel(phase)}</span>
                    )}
                </div>
                <h2 className={cn("no-gradient mt-2 text-xl font-bold text-slate-900", cancelled && "line-through decoration-red-400 text-slate-500")}>
                    {e.title}
                </h2>
                {cancelled && e.cancelReason && <p className="mt-1 text-sm text-red-600">বাতিলের কারণ: {e.cancelReason}</p>}
            </div>

            {/* Manager actions */}
            {canManage && (
                <div className="flex flex-wrap gap-2">
                    <ActionBtn icon={<Pencil className="h-4 w-4" />} onClick={() => actions.onEdit(e)}>এডিট / Adjust</ActionBtn>
                    <ActionBtn icon={<Copy className="h-4 w-4" />} onClick={() => actions.onDuplicate(e)}>ডুপ্লিকেট</ActionBtn>
                    <ActionBtn icon={e.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />} onClick={() => actions.onPin(e)}>
                        {e.pinned ? "আনপিন" : "পিন"}
                    </ActionBtn>
                    {isMeeting(e) && e.status === "scheduled" && (
                        <>
                            <ActionBtn tone="green" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => actions.onComplete(e)}>সম্পন্ন</ActionBtn>
                            <ActionBtn tone="red" icon={<XCircle className="h-4 w-4" />} onClick={() => actions.onCancel(e)}>বাতিল</ActionBtn>
                        </>
                    )}
                    {isMeeting(e) && completed && !editingMinutes && (
                        <ActionBtn icon={<Pencil className="h-4 w-4" />} onClick={() => setEditingMinutes(true)}>
                            {e.minutes ? "মিনিটস এডিট" : "মিনিটস যোগ করুন"}
                        </ActionBtn>
                    )}
                    {(completed || cancelled) && (
                        <ActionBtn icon={<RotateCcw className="h-4 w-4" />} onClick={() => actions.onReopen(e)}>আবার চালু</ActionBtn>
                    )}
                    <ActionBtn tone="red" icon={<Trash2 className="h-4 w-4" />} onClick={() => actions.onDelete(e)}>মুছুন</ActionBtn>
                </div>
            )}

            {/* Facts */}
            <dl className="grid gap-3 text-sm">
                <Fact label="🗓️ সময়">{rangeText(e)}{e.allDay && <span className="ml-1 text-xs text-slate-400">(সারাদিন)</span>}</Fact>
                {e.location && <Fact label="📍 স্থান">{e.location}</Fact>}
                {e.onlineLink && (
                    <Fact label="🔗 অনলাইন লিংক">
                        <a href={e.onlineLink} target="_blank" rel="noopener noreferrer" className="break-all text-blue-600 hover:underline">{e.onlineLink}</a>
                    </Fact>
                )}
                {e.batches.length > 0 && (
                    <Fact label="🎓 ব্যাচ">
                        <div className="flex flex-wrap gap-1">
                            {e.batches.map((b) => <span key={b.id} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{b.name}</span>)}
                        </div>
                    </Fact>
                )}
                {e.assignees.length > 0 && <Fact label="👤 দায়িত্বপ্রাপ্ত">{e.assignees.map((a) => a.displayName).join(", ")}</Fact>}
                {e.series && (
                    <Fact label="🔁 পুনরাবৃত্তি">
                        {e.series.frequency === "weekly" ? "সাপ্তাহিক" : "মাসিক"}
                        {e.series.interval > 1 && ` (প্রতি ${bn(e.series.interval)} ${e.series.frequency === "weekly" ? "সপ্তাহে" : "মাসে"})`}
                        {` · ${bnDate(new Date(`${e.series.untilDate}T00:00:00+06:00`), true)} পর্যন্ত`}
                    </Fact>
                )}
            </dl>

            {/* Share / calendar */}
            <div className="flex flex-wrap gap-2">
                <a
                    href={noticeBoardApi.icsUrl(e.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                    <CalendarPlus className="h-4 w-4" /> ক্যালেন্ডারে যোগ করুন
                </a>
                <button
                    type="button"
                    onClick={shareWhatsApp}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#1ebe5a]"
                >
                    💬 WhatsApp-এ শেয়ার
                </button>
                <button
                    type="button"
                    onClick={copyText}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                    <ClipboardCopy className="h-4 w-4" /> কপি
                </button>
            </div>

            {/* Description */}
            {e.description && (
                <Section title="বিবরণ">
                    <div
                        className={RICH_CLS}
                        // Description is sanitized on write by the API.
                        dangerouslySetInnerHTML={{ __html: e.description }}
                    />
                </Section>
            )}

            {/* Attachments */}
            {e.attachments.length > 0 && (
                <Section title={`📎 সংযুক্তি (${bn(e.attachments.length)})`}>
                    <ul className="space-y-1.5">
                        {e.attachments.map((a) => (
                            <li key={a.id}>
                                <a
                                    href={a.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
                                >
                                    <Download className="h-4 w-4 shrink-0 text-slate-400" />
                                    <span className="min-w-0 flex-1 truncate text-slate-800">{a.fileName}</span>
                                    <span className="shrink-0 text-xs text-slate-400">{fileSize(a.size)}</span>
                                </a>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}

            {/* Minutes */}
            {editingMinutes && (
                <Section title="📝 মিনিটস এডিট">
                    <MinutesEditor
                        event={e}
                        mode="save"
                        onSaved={(saved) => {
                            setEditingMinutes(false);
                            actions.onMinutesSaved(saved);
                        }}
                        onCancel={() => setEditingMinutes(false)}
                    />
                </Section>
            )}
            {e.minutes && !editingMinutes && (
                <Section title="📝 মিটিং মিনিটস">
                    {e.minutes.discussion && (
                        <div className="mb-3">
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">আলোচনা</p>
                            {/* Minutes are sanitized on write by the API. */}
                            <div className={RICH_CLS} dangerouslySetInnerHTML={{ __html: e.minutes.discussion }} />
                        </div>
                    )}
                    {e.minutes.decisions && (
                        <div className="mb-2">
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">সিদ্ধান্ত</p>
                            <div className={RICH_CLS} dangerouslySetInnerHTML={{ __html: e.minutes.decisions }} />
                        </div>
                    )}
                    <p className="text-xs text-slate-400">
                        লিখেছেন {e.minutes.recordedByName || "—"} · {bnDateTime(e.minutes.updatedAt)}
                        {e.minutes.emailedAt && ` · ইমেইল পাঠানো হয়েছে ${bnDateTime(e.minutes.emailedAt)}`}
                    </p>
                </Section>
            )}

            {/* Action items */}
            {e.actionItems.length > 0 && (
                <Section title={`☑️ করণীয় (${bn(e.actionItems.filter((i) => !i.done).length)}/${bn(e.actionItems.length)} বাকি)`}>
                    <ul className="space-y-1.5">
                        {e.actionItems.map((it) => {
                            const mine = it.assignee?.id === meta.me.id;
                            const canTick = canManage || mine;
                            return (
                                <li key={it.id} className={cn("flex items-start gap-2 rounded-lg border px-2.5 py-2", mine ? "border-emerald-200 bg-emerald-50/40" : "border-slate-100")}>
                                    <button
                                        type="button"
                                        disabled={!canTick || busyItem === it.id}
                                        onClick={() => toggleItem(it)}
                                        aria-label={it.done ? "অসম্পন্ন করুন" : "সম্পন্ন করুন"}
                                        className={cn("mt-0.5", canTick ? "hover:text-emerald-600" : "cursor-not-allowed opacity-50", it.done ? "text-emerald-600" : "text-slate-400")}
                                    >
                                        {it.done ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5" />}
                                    </button>
                                    <div className="min-w-0 flex-1">
                                        <p className={cn("text-sm", it.done ? "text-slate-400 line-through" : "text-slate-800")}>{it.task}</p>
                                        <p className="text-xs text-slate-500">
                                            {it.assignee ? `👤 ${it.assignee.displayName}${mine ? " (আপনি)" : ""}` : "👤 —"}
                                            {it.dueDate && ` · ⏰ ${bnDate(new Date(`${it.dueDate}T00:00:00+06:00`))}`}
                                        </p>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </Section>
            )}

            {/* Recipients (managers) */}
            {canManage && e.emailEnabled && (
                <Section title={`📧 ইমেইল প্রাপক (${bn(e.recipients.length || e.recipientCount)})`}>
                    {e.recipients.length ? (
                        <div className="flex flex-wrap gap-1">
                            {e.recipients.map((r) => <span key={r.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{r.displayName}</span>)}
                        </div>
                    ) : (
                        <p className="text-sm text-slate-500">কোনো প্রাপক নেই</p>
                    )}
                </Section>
            )}
            {canManage && !e.emailEnabled && <p className="text-xs text-slate-400">📧 এই প্রোগ্রামের ইমেইল বন্ধ আছে</p>}

            {/* History */}
            {e.history.length > 0 && (
                <Section
                    title={
                        <button type="button" onClick={() => setShowHistory((s) => !s)} className="inline-flex items-center gap-1.5">
                            <History className="h-4 w-4" /> পরিবর্তনের ইতিহাস ({bn(e.history.length)}) <span className="text-xs text-slate-400">{showHistory ? "▲" : "▼"}</span>
                        </button>
                    }
                >
                    {showHistory && (
                        <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                            {e.history.map((h) => {
                                const rows = historyChanges(h.changes);
                                return (
                                    <li key={h.id} className="relative text-sm">
                                        <span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-slate-300" aria-hidden />
                                        <p className="text-slate-800">
                                            <span className="font-medium">{historyLabel(h.action)}</span>
                                            <span className="text-slate-500"> — {h.actorName || "—"}</span>
                                        </p>
                                        <p className="text-xs text-slate-400">{bnDateTime(h.createdAt)}</p>
                                        {rows.length > 0 && (
                                            <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                                                {rows.map((r) => (
                                                    <li key={r.field}>
                                                        <span className="text-slate-500">{fieldLabel(r.field)}:</span>{" "}
                                                        {r.from !== undefined && <><span className="line-through decoration-slate-400">{r.from}</span> → </>}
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
                </Section>
            )}

            <div className="border-t border-slate-100 pt-3 text-xs text-slate-400">
                <p>তৈরি করেছেন {e.createdByName || "—"} · {bnDateTime(e.createdAt)}</p>
                {e.updatedByName && e.updatedAt !== e.createdAt && <p>সর্বশেষ আপডেট {e.updatedByName} · {bnDateTime(e.updatedAt)}</p>}
            </div>
        </div>
    );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-[7.5rem_1fr] gap-2">
            <dt className="text-slate-500">{label}</dt>
            <dd className="min-w-0 text-slate-800">{children}</dd>
        </div>
    );
}

function Section({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
    return (
        <section>
            <h3 className="no-gradient mb-2 text-sm font-semibold text-slate-800">{title}</h3>
            {children}
        </section>
    );
}

function ActionBtn({
    children,
    icon,
    onClick,
    tone = "plain",
}: {
    children: React.ReactNode;
    icon: React.ReactNode;
    onClick(): void;
    tone?: "plain" | "green" | "red";
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium",
                tone === "green" && "bg-emerald-600 text-white hover:bg-emerald-700",
                tone === "red" && "border border-red-200 text-red-600 hover:bg-red-50",
                tone === "plain" && "border border-slate-200 text-slate-700 hover:bg-slate-50",
            )}
        >
            {icon}
            {children}
        </button>
    );
}

function DrawerSkeleton() {
    return (
        <div className="space-y-4 p-5">
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200" />
            <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
        </div>
    );
}
