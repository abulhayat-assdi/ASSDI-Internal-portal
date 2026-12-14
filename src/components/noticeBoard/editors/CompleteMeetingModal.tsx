"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { CheckCircle2, ListChecks, Plus, Trash2 } from "lucide-react";
import RichTextEditor from "@/components/ui/RichTextEditor";
import { cn } from "@/lib/utils";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { enRange } from "@/lib/noticeBoard/time";
import type { ActionItemInput, MinutesInput, NoticeEventDTO, NoticeEventDetailDTO } from "@/lib/noticeBoard/types";
import { EditorModal, Spinner, btnPrimary, btnSecondary, errMsg, inputCls, labelCls, useStaff } from "./shared";

interface ActionRow {
    key: string;
    id?: string;
    task: string;
    assigneeId: string;
    dueDate: string;
}

let rowSeq = 0;
const newRow = (): ActionRow => ({ key: `r${++rowSeq}`, task: "", assigneeId: "", dueDate: "" });

export interface MinutesEditorProps {
    /** Full event (from noticeBoardApi.getEvent); existing minutes and action items are prefilled. */
    event: NoticeEventDetailDTO;
    /** "complete" marks the meeting completed (noticeBoardApi.complete); "save" only saves minutes (noticeBoardApi.saveMinutes). */
    mode?: "complete" | "save";
    onSaved(event: NoticeEventDTO): void;
    onCancel?(): void;
    className?: string;
}

/**
 * Meeting minutes form: discussion, decisions, action items, and an optional
 * "email the minutes" checkbox. Used by CompleteMeetingModal and reusable
 * inside the board's detail drawer for editing minutes later.
 */
export function MinutesEditor({ event, mode = "save", onSaved, onCancel, className }: MinutesEditorProps) {
    const { staff, loading: staffLoading } = useStaff(true);
    const [discussion, setDiscussion] = useState(event.minutes?.discussion ?? "");
    const [decisions, setDecisions] = useState(event.minutes?.decisions ?? "");
    const [rows, setRows] = useState<ActionRow[]>(() =>
        event.actionItems.length
            ? event.actionItems.map((a) => ({ key: `r${++rowSeq}`, id: a.id, task: a.task, assigneeId: a.assignee?.id ?? "", dueDate: a.dueDate ?? "" }))
            : []
    );
    const [sendEmail, setSendEmail] = useState(false);
    const [saving, setSaving] = useState(false);
    const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

    const emailOff = !event.emailEnabled || event.recipientCount === 0;
    const alreadyEmailed = !!event.minutes?.emailedAt;

    // Assignees that are no longer in the staff list still show by name.
    const extraAssignees = useMemo(() => {
        const ids = new Set(staff.map((s) => s.id));
        return event.actionItems.filter((a) => a.assignee && !ids.has(a.assignee.id)).map((a) => a.assignee!);
    }, [staff, event.actionItems]);

    const updateRow = (key: string, patch: Partial<ActionRow>) => {
        setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
        if (patch.task !== undefined) setRowErrors((e) => ({ ...e, [key]: "" }));
    };

    const submit = async () => {
        const errs: Record<string, string> = {};
        for (const r of rows) {
            const touched = r.assigneeId || r.dueDate;
            if (!r.task.trim() && touched) errs[r.key] = "Describe the task.";
        }
        if (Object.values(errs).some(Boolean)) {
            setRowErrors(errs);
            toast.error("Describe the task for each action item.");
            return;
        }
        const actionItems: ActionItemInput[] = rows
            .filter((r) => r.task.trim())
            .map((r) => ({ ...(r.id ? { id: r.id } : {}), task: r.task.trim(), assigneeId: r.assigneeId || null, dueDate: r.dueDate || null }));
        const input: MinutesInput = { discussion, decisions, actionItems, sendEmail: !emailOff && sendEmail };
        setSaving(true);
        try {
            const { event: saved } = mode === "complete" ? await noticeBoardApi.complete(event.id, input) : await noticeBoardApi.saveMinutes(event.id, input);
            toast.success(mode === "complete" ? "Meeting marked as completed" : "Minutes saved");
            onSaved(saved);
        } catch (e) {
            toast.error(errMsg(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={cn("space-y-5", className)}>
            <div>
                <label className={labelCls}>Discussion</label>
                <div className="rounded-lg border border-slate-300 overflow-hidden">
                    <RichTextEditor value={discussion} onChange={setDiscussion} placeholder="What was discussed…" />
                </div>
            </div>
            <div>
                <label className={labelCls}>Decisions</label>
                <div className="rounded-lg border border-slate-300 overflow-hidden">
                    <RichTextEditor value={decisions} onChange={setDecisions} placeholder="Decisions taken…" />
                </div>
            </div>

            <div>
                <div className="flex items-center justify-between mb-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                        <ListChecks className="w-4 h-4 text-slate-500" /> Action items
                    </span>
                    <button type="button" onClick={() => setRows((r) => [...r, newRow()])} className="inline-flex items-center gap-1 text-sm text-brand-700 font-medium hover:underline">
                        <Plus className="w-4 h-4" /> Add task
                    </button>
                </div>
                {rows.length === 0 ? (
                    <p className="text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg px-3 py-4 text-center">No action items yet.</p>
                ) : (
                    <div className="space-y-2">
                        <div className="hidden sm:grid grid-cols-[1fr_11rem_9.5rem] gap-2 pl-[2.375rem] pr-[2.875rem] text-[11px] font-medium text-slate-500">
                            <span>Task</span>
                            <span>Assignee</span>
                            <span>Due date</span>
                        </div>
                        {rows.map((r, i) => (
                            <div key={r.key} className="rounded-lg border border-slate-200 p-2.5 bg-slate-50/50">
                                <div className="flex items-start gap-2">
                                    <span className="mt-2 text-xs text-slate-400 w-5 shrink-0 text-right">{i + 1}.</span>
                                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[1fr_11rem_9.5rem] gap-2">
                                        <div>
                                            <input
                                                className={cn(inputCls, rowErrors[r.key] && "border-red-400")}
                                                value={r.task}
                                                onChange={(e) => updateRow(r.key, { task: e.target.value })}
                                                placeholder="Task"
                                                aria-label="Task"
                                            />
                                            {rowErrors[r.key] && <p className="mt-1 text-xs text-red-600">{rowErrors[r.key]}</p>}
                                        </div>
                                        <select className={inputCls} value={r.assigneeId} onChange={(e) => updateRow(r.key, { assigneeId: e.target.value })} aria-label="Assignee">
                                            <option value="">{staffLoading ? "Loading…" : "Assignee —"}</option>
                                            {staff.map((s) => (
                                                <option key={s.id} value={s.id}>
                                                    {s.displayName}
                                                </option>
                                            ))}
                                            {extraAssignees.map((a) => (
                                                <option key={a.id} value={a.id}>
                                                    {a.displayName}
                                                </option>
                                            ))}
                                        </select>
                                        <input type="date" className={inputCls} value={r.dueDate} onChange={(e) => updateRow(r.key, { dueDate: e.target.value })} aria-label="Due date" title="Due date" />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                                        className="mt-1 p-1.5 rounded hover:bg-red-50 text-red-500 shrink-0"
                                        title="Remove"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div>
                <label className={cn("flex items-start gap-2.5 text-sm", emailOff ? "text-slate-400 cursor-not-allowed" : "text-slate-700 cursor-pointer")}>
                    <input
                        type="checkbox"
                        className="mt-0.5 w-4 h-4 accent-brand-600"
                        checked={!emailOff && sendEmail}
                        disabled={emailOff}
                        onChange={(e) => setSendEmail(e.target.checked)}
                    />
                    <span>
                        Email the minutes to recipients
                        {emailOff ? (
                            <span className="block text-xs text-slate-400">Email is off for this meeting — edit it and turn email on to send the minutes.</span>
                        ) : alreadyEmailed ? (
                            <span className="block text-xs text-slate-500">Already sent once — tick to send the updated minutes again.</span>
                        ) : null}
                    </span>
                </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                {onCancel && (
                    <button type="button" className={btnSecondary} onClick={onCancel} disabled={saving}>
                        Cancel
                    </button>
                )}
                <button type="button" className={btnPrimary} onClick={submit} disabled={saving}>
                    {saving ? <Spinner /> : mode === "complete" ? <CheckCircle2 className="w-4 h-4" /> : null}
                    {mode === "complete" ? "Complete meeting" : "Save minutes"}
                </button>
            </div>
        </div>
    );
}

export interface CompleteMeetingModalProps {
    open: boolean;
    onClose(): void;
    onDone(event: NoticeEventDTO): void;
    eventId: string;
    meta: NoticeBoardMeta;
}

export function CompleteMeetingModal({ open, onClose, onDone, eventId }: CompleteMeetingModalProps) {
    const [event, setEvent] = useState<NoticeEventDetailDTO | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open || !eventId) return;
        let alive = true;
        setEvent(null);
        setError(null);
        noticeBoardApi
            .getEvent(eventId)
            .then(({ event }) => alive && setEvent(event))
            .catch((e) => alive && setError(errMsg(e)));
        return () => {
            alive = false;
        };
    }, [open, eventId]);

    return (
        <EditorModal
            open={open}
            onClose={onClose}
            title="Complete meeting"
            subtitle={
                event ? (
                    <>
                        {event.title} · {enRange({ startAt: new Date(event.startAt), endAt: event.endAt ? new Date(event.endAt) : null, allDay: event.allDay })}
                    </>
                ) : undefined
            }
            size="lg"
        >
            {error ? (
                <div className="py-10 text-center text-sm text-red-600">{error}</div>
            ) : !event ? (
                <div className="py-16 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            ) : (
                <MinutesEditor key={event.id} event={event} mode="complete" onSaved={onDone} onCancel={onClose} />
            )}
        </EditorModal>
    );
}

export default CompleteMeetingModal;
