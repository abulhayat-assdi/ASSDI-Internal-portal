"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { CalendarRange, LayoutTemplate, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { addDaysToKey, dhakaDateKey, toBnDigits } from "@/lib/noticeBoard/time";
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
            [...meta.batches]
                .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"))
                .map((b) => ({ id: b.id, label: b.name, sub: b.status === "active" ? undefined : b.status, muted: b.status !== "active" })),
        [meta.batches]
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
        batchIds.length === 0 ? "{batch}" : batchById.get(batchIds[0])?.name + (batchIds.length > 1 ? ` (+${toBnDigits(batchIds.length - 1)})` : "");
    const activeSteps = rows.filter((r) => !r.skip).length;
    const total = activeSteps * batchIds.length;

    const submit = async () => {
        if (!template) return;
        const e: Record<string, string> = {};
        if (batchIds.length === 0) e.batches = "অন্তত একটি ব্যাচ বাছাই করুন।";
        if (activeSteps === 0) e.steps = "অন্তত একটি ধাপ রাখুন।";
        rows.forEach((r, i) => {
            if (r.skip) return;
            if (!r.title.trim()) e[`row${i}`] = "শিরোনাম দিন।";
            else if (!isDateKey(r.startDate)) e[`row${i}`] = "শুরুর তারিখ দিন।";
            else if (r.endDate && (!isDateKey(r.endDate) || r.endDate < r.startDate)) e[`row${i}`] = "শেষের তারিখ শুরুর তারিখের আগে হতে পারে না।";
            else if (r.endTime && !r.startTime) e[`row${i}`] = "শেষের সময় দিলে শুরুর সময়ও দিন।";
            else if (r.startTime && r.endTime && (r.endDate || r.startDate) === r.startDate && r.endTime <= r.startTime)
                e[`row${i}`] = "শেষের সময় শুরুর সময়ের পরে হতে হবে।";
        });
        if (Object.values(e).some(Boolean)) {
            setErrors(e);
            toast.error(Object.values(e).find(Boolean)!);
            return;
        }
        const input: ApplyTemplateInput = {
            batchIds,
            steps: rows.map((r, i) =>
                r.skip
                    ? null
                    : {
                          startDate: r.startDate,
                          endDate: r.endDate && r.endDate !== r.startDate ? r.endDate : null,
                          startTime: r.startTime || null,
                          endTime: r.startTime && r.endTime ? r.endTime : null,
                          ...(r.title.trim() !== template.steps[i]?.title ? { title: r.title.trim() } : {}),
                      }
            ),
            emailEnabled,
            recipientIds: emailEnabled ? recipientIds : [],
        };
        setSaving(true);
        try {
            const { events } = await noticeBoardApi.applyTemplate(template.id, input);
            toast.success(`মোট ${toBnDigits(events.length)}টি প্রোগ্রাম তৈরি হয়েছে`);
            onDone(events.length);
        } catch (err) {
            toast.error(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const footer = (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:justify-end">
            {template && total > 0 && <span className="text-sm text-slate-500 sm:mr-auto text-center">মোট {toBnDigits(total)}টি প্রোগ্রাম তৈরি হবে</span>}
            <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                বাতিল
            </button>
            <button type="button" className={btnPrimary} onClick={submit} disabled={saving || !template}>
                {saving && <Spinner />}
                টাইমলাইন তৈরি করুন
            </button>
        </div>
    );

    return (
        <EditorModal open={open} onClose={saving ? () => undefined : onClose} title="ব্যাচ টাইমলাইন টেমপ্লেট প্রয়োগ" footer={footer} size="xl">
            {loadError ? (
                <div className="py-10 text-center text-sm text-red-600">{loadError}</div>
            ) : !templates ? (
                <div className="py-16 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            ) : templates.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                    <LayoutTemplate className="w-10 h-10 mx-auto text-slate-300" />
                    <p className="text-sm text-slate-600">এখনো কোনো টেমপ্লেট নেই।</p>
                    <Link href="/dashboard/notice-board/manage?tab=templates" className={btnPrimary}>
                        টেমপ্লেট তৈরি করুন
                    </Link>
                </div>
            ) : (
                <div className="space-y-5">
                    <div>
                        <label className={labelCls}>টেমপ্লেট</label>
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
                                        {toBnDigits(t.steps.length)}টি ধাপ · {t.steps.map((s) => s.title.replace(/\{batch\}\s*[—-]?\s*/g, "")).join(" → ")}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {template && (
                        <>
                            <div>
                                <label className={labelCls}>
                                    ব্যাচ <span className="text-red-500">*</span>
                                </label>
                                <ChipMultiSelect
                                    options={batchOptions}
                                    value={batchIds}
                                    onChange={(v) => {
                                        setBatchIds(v);
                                        setErrors((e) => ({ ...e, batches: "" }));
                                    }}
                                    placeholder="ব্যাচ বাছাই করুন"
                                />
                                {errors.batches && <p className="mt-1 text-xs text-red-600">{errors.batches}</p>}
                                {batchIds.length > 1 && <p className="mt-1 text-xs text-slate-500">প্রতিটি ব্যাচের জন্য আলাদা করে একই তারিখে প্রোগ্রাম তৈরি হবে।</p>}
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-2 gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                                        <CalendarRange className="w-4 h-4 text-slate-500" /> ধাপসমূহ
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const first = rows.find((r) => !r.skip)?.startDate;
                                            if (isDateKey(first)) setRows(chainRows(template, first, rows));
                                        }}
                                        className="inline-flex items-center gap-1 text-xs text-brand-700 font-medium hover:underline"
                                        title="প্রথম ধাপের তারিখ থেকে বাকিগুলো পরপর সাজান"
                                    >
                                        <Wand2 className="w-3.5 h-3.5" /> প্রথম ধাপ থেকে পরপর সাজান
                                    </button>
                                </div>
                                {errors.steps && <p className="mb-2 text-xs text-red-600">{errors.steps}</p>}
                                <div className="space-y-2">
                                    {rows.map((r, i) => {
                                        const step = template.steps[i];
                                        const cat = catById.get(step.categoryId);
                                        const days = Math.max(1, step.durationDays || 1);
                                        return (
                                            <div key={i} className={cn("rounded-xl border p-3", r.skip ? "border-slate-200 bg-slate-50 opacity-60" : "border-slate-200")}>
                                                <div className="flex items-start gap-3">
                                                    <span
                                                        className="mt-1 h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-sm text-white"
                                                        style={{ backgroundColor: cat?.color ?? "#64748b" }}
                                                        title={cat?.name}
                                                    >
                                                        {cat?.icon || toBnDigits(i + 1)}
                                                    </span>
                                                    <div className="flex-1 min-w-0 space-y-2">
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                className={cn(inputCls, "font-medium")}
                                                                value={r.title}
                                                                disabled={r.skip}
                                                                onChange={(e) => updateRow(i, { title: e.target.value })}
                                                                aria-label="শিরোনাম"
                                                            />
                                                            <label className="shrink-0 inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                                                                <input type="checkbox" className="w-4 h-4 accent-slate-600" checked={r.skip} onChange={(e) => updateRow(i, { skip: e.target.checked })} />
                                                                বাদ দিন
                                                            </label>
                                                        </div>
                                                        {!r.skip && (
                                                            <>
                                                                <p className="text-xs text-slate-500 truncate">
                                                                    প্রিভিউ: <span className="text-slate-700">{r.title.replace(/\{batch\}/g, previewBatch)}</span>
                                                                    {cat && <> · {cat.name}</>} · {toBnDigits(days)} দিন
                                                                </p>
                                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                                    <div>
                                                                        <span className="block text-[11px] text-slate-500 mb-0.5">শুরুর তারিখ</span>
                                                                        <input
                                                                            type="date"
                                                                            className={inputCls}
                                                                            value={r.startDate}
                                                                            onChange={(e) => {
                                                                                const v = e.target.value;
                                                                                updateRow(i, { startDate: v, ...(isDateKey(v) ? { endDate: addDaysToKey(v, days - 1) } : {}) });
                                                                            }}
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <span className="block text-[11px] text-slate-500 mb-0.5">শেষের তারিখ</span>
                                                                        <input
                                                                            type="date"
                                                                            className={inputCls}
                                                                            value={r.endDate}
                                                                            min={r.startDate || undefined}
                                                                            onChange={(e) => updateRow(i, { endDate: e.target.value })}
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <span className="block text-[11px] text-slate-500 mb-0.5">শুরুর সময় (ঐচ্ছিক)</span>
                                                                        <input type="time" className={inputCls} value={r.startTime} onChange={(e) => updateRow(i, { startTime: e.target.value })} />
                                                                    </div>
                                                                    <div>
                                                                        <span className="block text-[11px] text-slate-500 mb-0.5">শেষের সময় (ঐচ্ছিক)</span>
                                                                        <input type="time" className={inputCls} value={r.endTime} onChange={(e) => updateRow(i, { endTime: e.target.value })} />
                                                                    </div>
                                                                </div>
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
                                label="এই টাইমলাইনের প্রোগ্রামগুলোর জন্য ইমেইল ও রিমাইন্ডার চালু রাখুন"
                                hint="সব প্রোগ্রামের তালিকাসহ একটি সারাংশ মেইল যাবে। প্রতিটির শুরুর ১ ঘণ্টা আগে রিমাইন্ডার যাবে (সময় দেওয়া থাকলে), সময় বদলালে সাথে সাথে মেইল যাবে।"
                            />
                        </>
                    )}
                </div>
            )}
        </EditorModal>
    );
}

export default ApplyTemplateModal;
