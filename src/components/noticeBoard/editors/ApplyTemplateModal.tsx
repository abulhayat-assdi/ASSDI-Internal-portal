"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { CalendarRange, LayoutTemplate, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { kindConfig, type KindConfig } from "@/lib/noticeBoard/kinds";
import { addDaysToKey, dhakaDateKey } from "@/lib/noticeBoard/time";
import type { ApplyTemplateInput, TimelineTemplateDTO } from "@/lib/noticeBoard/types";
import { EmailRecipientsSection } from "./RecipientPicker";
import { isDateKey } from "./recurrence";
import { ChipMultiSelect, EditorModal, Spinner, btnPrimary, btnSecondary, errMsg, inputCls, labelCls, useStaff } from "./shared";

export interface ApplyTemplateModalProps {
    open: boolean;
    onClose(): void;
    onDone(count: number): void;
    meta: NoticeBoardMeta;
}

interface StepRow {
    skip: boolean;
    title: string;
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
}

type StepInput = NonNullable<ApplyTemplateInput["steps"][number]>;

/** Lay the steps out back-to-back from `from`, each lasting its durationDays. */
function chainRows(t: TimelineTemplateDTO, from: string, prev?: StepRow[]): StepRow[] {
    let cursor = from;
    return t.steps.map((s, i) => {
        const days = Math.max(1, s.durationDays || 1);
        const row: StepRow = {
            skip: prev?.[i]?.skip ?? false,
            title: prev?.[i]?.title ?? s.title,
            startDate: cursor,
            endDate: addDaysToKey(cursor, days - 1),
            startTime: prev?.[i]?.startTime ?? s.startTime ?? "",
            endTime: prev?.[i]?.endTime ?? s.endTime ?? "",
        };
        if (!row.skip) cursor = addDaysToKey(cursor, days);
        return row;
    });
}

/** Does this step show an end date? Applications and holidays always; sessions only when they last several days. */
function hasEndDate(cfg: KindConfig, days: number) {
    return cfg.timing === "window" || cfg.timing === "dateRange" || (cfg.timing === "session" && days > 1);
}

/** Validation message for a step row, or "". */
function rowError(r: StepRow, cfg: KindConfig, days: number): string {
    if (!r.title.trim()) return "Enter a title.";
    if (!isDateKey(r.startDate)) return cfg.timing === "window" ? "Enter the opening date." : "Enter the date.";
    const withEnd = hasEndDate(cfg, days);
    if (cfg.timing === "window" && !isDateKey(r.endDate)) return "Enter the closing date.";
    if (withEnd && r.endDate) {
        if (!isDateKey(r.endDate)) return "Enter a valid end date.";
        if (r.endDate < r.startDate) return cfg.timing === "window" ? "Closing date can't be before the opening date." : "End date can't be before the start date.";
    }
    if (cfg.timing === "session") {
        const endDate = withEnd && r.endDate ? r.endDate : r.startDate;
        if (r.endTime && !r.startTime) return "Enter a start time when you give an end time.";
        if (r.startTime && !r.endTime && endDate !== r.startDate) return "Enter an end time for a step over several days.";
        if (r.startTime && r.endTime && endDate === r.startDate && r.endTime <= r.startTime) return "End time must be after the start time.";
    }
    if (cfg.timing === "window" && r.endDate === r.startDate && r.startTime && r.endTime && r.endTime <= r.startTime)
        return "Closing time must be after the opening time.";
    return "";
}

/** Row → apply input, shaped by the step's kind. */
function rowToStep(r: StepRow, cfg: KindConfig, days: number): Omit<StepInput, "title"> {
    // Sent as typed (even when it equals the start date), so the server doesn't stretch it to the step's duration.
    const endDate = hasEndDate(cfg, days) && r.endDate ? r.endDate : null;
    switch (cfg.timing) {
        case "window": {
            const timed = !!(r.startTime || r.endTime);
            return {
                startDate: r.startDate,
                endDate,
                startTime: timed ? r.startTime || "00:00" : null,
                endTime: timed ? r.endTime || "23:59" : null,
            };
        }
        case "dateRange":
            return { startDate: r.startDate, endDate, startTime: null, endTime: null };
        case "date":
            return { startDate: r.startDate, endDate: null, startTime: r.startTime || null, endTime: null };
        case "session":
            return { startDate: r.startDate, endDate, startTime: r.startTime || null, endTime: r.startTime && r.endTime ? r.endTime : null };
    }
}

export function ApplyTemplateModal({ open, onClose, onDone, meta }: ApplyTemplateModalProps) {
    const [templates, setTemplates] = useState<TimelineTemplateDTO[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [templateId, setTemplateId] = useState("");
    const [batchIds, setBatchIds] = useState<string[]>([]);
    const [rows, setRows] = useState<StepRow[]>([]);
    const [emailEnabled, setEmailEnabled] = useState(false);
    const [recipientIds, setRecipientIds] = useState<string[]>([]);
    const [recipientsTouched, setRecipientsTouched] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const { staff, loading: staffLoading } = useStaff(open);

    useEffect(() => {
        if (!open) return;
        let alive = true;
        setTemplates(null);
        setLoadError(null);
        setTemplateId("");
        setBatchIds([]);
        setRows([]);
        setEmailEnabled(false);
        setRecipientsTouched(false);
        setErrors({});
        noticeBoardApi
            .templates()
            .then(({ templates }) => {
                if (!alive) return;
                setTemplates(templates);
                if (templates.length === 1) selectTemplate(templates[0]);
            })
            .catch((e) => alive && setLoadError(errMsg(e)));
        return () => {
            alive = false;
        };
    }, [open]);

    useEffect(() => {
        if (!recipientsTouched && staff.length) setRecipientIds(staff.map((s) => s.id));
    }, [staff, recipientsTouched]);

    const template = templates?.find((t) => t.id === templateId) ?? null;
    const catById = useMemo(() => new Map(meta.categories.map((c) => [c.id, c])), [meta.categories]);
    const batchById = useMemo(() => new Map(meta.batches.map((b) => [b.id, b])), [meta.batches]);
    const batchOptions = useMemo(
        () =>
            meta.batches
                // Running batches, plus finished ones this program already has.
                .filter((b) => b.status === "active" || batchIds.includes(b.id))
                .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"))
                .map((b) => ({ id: b.id, label: b.name, sub: b.status === "active" ? undefined : b.status, muted: b.status !== "active" })),
        [meta.batches, batchIds]
    );

    function selectTemplate(t: TimelineTemplateDTO) {
        setTemplateId(t.id);
        setRows(chainRows(t, dhakaDateKey(new Date())));
        setErrors({});
    }

    const updateRow = (i: number, patch: Partial<StepRow>) => {
        setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
        setErrors((e) => ({ ...e, [`row${i}`]: "" }));
    };

    const previewBatch =
        batchIds.length === 0 ? "{batch}" : batchById.get(batchIds[0])?.name + (batchIds.length > 1 ? ` (+${batchIds.length - 1})` : "");
    const activeSteps = rows.filter((r) => !r.skip).length;
    const total = activeSteps * batchIds.length;

    const stepInfo = (i: number) => {
        const step = template?.steps[i];
        const cat = step ? catById.get(step.categoryId) : undefined;
        return { step, cat, cfg: kindConfig(cat?.kind), days: Math.max(1, step?.durationDays || 1) };
    };

    const submit = async () => {
        if (!template) return;
        const e: Record<string, string> = {};
        if (batchIds.length === 0) e.batches = "Choose at least one batch.";
        if (activeSteps === 0) e.steps = "Keep at least one step.";
        rows.forEach((r, i) => {
            if (r.skip) return;
            const { cfg, days } = stepInfo(i);
            const msg = rowError(r, cfg, days);
            if (msg) e[`row${i}`] = msg;
        });
        if (Object.values(e).some(Boolean)) {
            setErrors(e);
            toast.error(Object.values(e).find(Boolean)!);
            return;
        }
        const input: ApplyTemplateInput = {
            batchIds,
            steps: rows.map((r, i) => {
                if (r.skip) return null;
                const { cfg, days } = stepInfo(i);
                return {
                    ...rowToStep(r, cfg, days),
                    ...(r.title.trim() !== template.steps[i]?.title ? { title: r.title.trim() } : {}),
                };
            }),
            emailEnabled,
            recipientIds: emailEnabled ? recipientIds : [],
        };
        setSaving(true);
        try {
            const { events } = await noticeBoardApi.applyTemplate(template.id, input);
            toast.success(`${events.length} program${events.length === 1 ? "" : "s"} created`);
            onDone(events.length);
        } catch (err) {
            toast.error(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const footer = (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:justify-end">
            {template && total > 0 && (
                <span className="text-sm text-slate-500 sm:mr-auto text-center">
                    Creates {total} program{total === 1 ? "" : "s"}
                </span>
            )}
            <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                Cancel
            </button>
            <button type="button" className={btnPrimary} onClick={submit} disabled={saving || !template}>
                {saving && <Spinner />}
                Create timeline
            </button>
        </div>
    );

    const small = "block text-[11px] text-slate-500 mb-0.5";

    return (
        <EditorModal open={open} onClose={saving ? () => undefined : onClose} title="Add batch timeline" footer={footer} size="xl">
            {loadError ? (
                <div className="py-10 text-center text-sm text-red-600">{loadError}</div>
            ) : !templates ? (
                <div className="py-16 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            ) : templates.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                    <LayoutTemplate className="w-10 h-10 mx-auto text-slate-300" />
                    <p className="text-sm text-slate-600">No templates yet.</p>
                    <Link href="/dashboard/notice-board/manage?tab=templates" className={btnPrimary}>
                        Create a template
                    </Link>
                </div>
            ) : (
                <div className="space-y-5">
                    <div>
                        <label className={labelCls}>Template</label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {templates.map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => selectTemplate(t)}
                                    className={cn(
                                        "text-left rounded-xl border p-3 transition-colors",
                                        t.id === templateId ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200 hover:bg-slate-50"
                                    )}
                                >
                                    <span className="block font-medium text-slate-800">{t.name}</span>
                                    <span className="block text-xs text-slate-500 mt-0.5 truncate">
                                        {t.steps.length} step{t.steps.length === 1 ? "" : "s"} · {t.steps.map((s) => s.title.replace(/\{batch\}\s*[—-]?\s*/g, "")).join(" → ")}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {template && (
                        <>
                            <div>
                                <label className={labelCls}>
                                    Batch <span className="text-red-500">*</span>
                                </label>
                                <ChipMultiSelect
                                    options={batchOptions}
                                    value={batchIds}
                                    onChange={(v) => {
                                        setBatchIds(v);
                                        setErrors((e) => ({ ...e, batches: "" }));
                                    }}
                                    placeholder="Choose batches"
                                />
                                {errors.batches && <p className="mt-1 text-xs text-red-600">{errors.batches}</p>}
                                {batchIds.length > 1 && <p className="mt-1 text-xs text-slate-500">Each batch gets its own copy of the steps, on the same dates.</p>}
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-2 gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                                        <CalendarRange className="w-4 h-4 text-slate-500" /> Steps
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const first = rows.find((r) => !r.skip)?.startDate;
                                            if (isDateKey(first)) setRows(chainRows(template, first, rows));
                                        }}
                                        className="inline-flex items-center gap-1 text-xs text-brand-700 font-medium hover:underline"
                                        title="Lay out the remaining steps one after another from the first step's date"
                                    >
                                        <Wand2 className="w-3.5 h-3.5" /> Chain from the first step
                                    </button>
                                </div>
                                {errors.steps && <p className="mb-2 text-xs text-red-600">{errors.steps}</p>}
                                <div className="space-y-2">
                                    {rows.map((r, i) => {
                                        const { cat, cfg, days } = stepInfo(i);
                                        const withEnd = hasEndDate(cfg, days);
                                        const isWindow = cfg.timing === "window";
                                        const startLabel = isWindow ? "Opens" : cfg.timing === "dateRange" ? "From" : withEnd ? "Start date" : "Date";
                                        const endLabel = isWindow ? "Closes" : cfg.timing === "dateRange" ? "To" : "End date";
                                        const dateField = (key: "startDate" | "endDate", label: string) => (
                                            <div>
                                                <span className={small}>{label}</span>
                                                <input
                                                    type="date"
                                                    className={inputCls}
                                                    value={r[key]}
                                                    min={key === "endDate" ? r.startDate || undefined : undefined}
                                                    onChange={(e) => {
                                                        const v = e.target.value;
                                                        if (key === "startDate") updateRow(i, { startDate: v, ...(isDateKey(v) && withEnd ? { endDate: addDaysToKey(v, days - 1) } : {}) });
                                                        else updateRow(i, { endDate: v });
                                                    }}
                                                    aria-label={label}
                                                />
                                            </div>
                                        );
                                        const timeField = (key: "startTime" | "endTime", label: string) => (
                                            <div>
                                                <span className={small}>{label}</span>
                                                <input type="time" className={inputCls} value={r[key]} onChange={(e) => updateRow(i, { [key]: e.target.value })} aria-label={label} />
                                            </div>
                                        );
                                        return (
                                            <div key={i} className={cn("rounded-xl border p-3", r.skip ? "border-slate-200 bg-slate-50 opacity-60" : "border-slate-200")}>
                                                <div className="flex items-start gap-3">
                                                    <span
                                                        className="mt-1 h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-sm text-white"
                                                        style={{ backgroundColor: cat?.color ?? "#64748b" }}
                                                        title={cat?.name}
                                                    >
                                                        {cat?.icon || i + 1}
                                                    </span>
                                                    <div className="flex-1 min-w-0 space-y-2">
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                className={cn(inputCls, "font-medium")}
                                                                value={r.title}
                                                                disabled={r.skip}
                                                                onChange={(e) => updateRow(i, { title: e.target.value })}
                                                                aria-label="Title"
                                                            />
                                                            <label className="shrink-0 inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                                                                <input type="checkbox" className="w-4 h-4 accent-slate-600" checked={r.skip} onChange={(e) => updateRow(i, { skip: e.target.checked })} />
                                                                Skip
                                                            </label>
                                                        </div>
                                                        {!r.skip && (
                                                            <>
                                                                <p className="text-xs text-slate-500 truncate">
                                                                    Preview: <span className="text-slate-700">{r.title.replace(/\{batch\}/g, previewBatch)}</span>
                                                                    {cat && <> · {cat.name}</>} · {cfg.label}
                                                                    {withEnd && <> · {days} day{days === 1 ? "" : "s"}</>}
                                                                </p>
                                                                {isWindow ? (
                                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                                        {dateField("startDate", "Opens")}
                                                                        {timeField("startTime", "Open time (optional)")}
                                                                        {dateField("endDate", "Closes")}
                                                                        {timeField("endTime", "Close time (optional)")}
                                                                    </div>
                                                                ) : cfg.timing === "dateRange" ? (
                                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                                        {dateField("startDate", startLabel)}
                                                                        {dateField("endDate", endLabel)}
                                                                    </div>
                                                                ) : cfg.timing === "date" ? (
                                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                                        {dateField("startDate", startLabel)}
                                                                        {timeField("startTime", "Time (optional)")}
                                                                    </div>
                                                                ) : (
                                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                                        {dateField("startDate", startLabel)}
                                                                        {withEnd ? dateField("endDate", endLabel) : <div className="hidden sm:block" />}
                                                                        {timeField("startTime", "Start time (optional)")}
                                                                        {timeField("endTime", "End time (optional)")}
                                                                    </div>
                                                                )}
                                                            </>
                                                        )}
                                                        {errors[`row${i}`] && <p className="text-xs text-red-600">{errors[`row${i}`]}</p>}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <EmailRecipientsSection
                                enabled={emailEnabled}
                                onEnabledChange={setEmailEnabled}
                                staff={staff}
                                staffLoading={staffLoading}
                                recipientIds={recipientIds}
                                onRecipientsChange={(ids) => {
                                    setRecipientsTouched(true);
                                    setRecipientIds(ids);
                                }}
                                label="Email the team about these programs"
                                hint="One summary email lists every program. Each one also gets a reminder 1 hour before it starts (when it has a time), and an email right away if its time changes."
                            />
                        </>
                    )}
                </div>
            )}
        </EditorModal>
    );
}

export default ApplyTemplateModal;
