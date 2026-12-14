"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, CalendarClock, FileText, Link2, MapPin, Paperclip, Pin, Repeat, Trash2, Undo2, Upload } from "lucide-react";
import RichTextEditor from "@/components/ui/RichTextEditor";
import { cn } from "@/lib/utils";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { BN_WEEKDAYS_SHORT, dhakaDateKey, dhakaTime, toBnDigits, weekdayOfKey } from "@/lib/noticeBoard/time";
import type {
    AttachmentDTO, ConflictDTO, NoticeEventDTO, NoticeEventDetailDTO, NoticeEventInput, NoticePriority, UploadedFileDTO,
} from "@/lib/noticeBoard/types";
import { EmailRecipientsSection } from "./RecipientPicker";
import { MAX_OCCURRENCES, MAX_RECURRENCE_DAYS, daysBetween, isDateKey, recurrenceDates } from "./recurrence";
import {
    ChipMultiSelect, EditorModal, Spinner, Switch, btnPrimary, btnSecondary, errMsg, inputCls, inputClsFixed, labelCls, useStaff,
} from "./shared";

export interface EventFormModalProps {
    open: boolean;
    onClose(): void;
    onSaved(event: NoticeEventDTO): void;
    eventId?: string | null;
    duplicateFromId?: string | null;
    meta: NoticeBoardMeta;
}

const PRIORITIES: { value: NoticePriority; label: string; cls: string }[] = [
    { value: "normal", label: "সাধারণ", cls: "border-slate-300 bg-slate-50 text-slate-700" },
    { value: "important", label: "গুরুত্বপূর্ণ", cls: "border-amber-300 bg-amber-50 text-amber-800" },
    { value: "urgent", label: "জরুরি", cls: "border-red-300 bg-red-50 text-red-700" },
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx";
const ALLOWED_EXT = new Set(["pdf", "jpg", "jpeg", "png", "webp", "doc", "docx", "xls", "xlsx"]);

type RepeatMode = "none" | "weekly" | "monthly";

interface PendingFile {
    key: string;
    name: string;
    size: number;
    status: "uploading" | "done" | "error";
    uploaded?: UploadedFileDTO;
    error?: string;
}

interface FormState {
    title: string;
    categoryId: string;
    batchIds: string[];
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    allDay: boolean;
    location: string;
    onlineLink: string;
    assigneeIds: string[];
    priority: NoticePriority;
    pinned: boolean;
    description: string;
    emailEnabled: boolean;
    recipientIds: string[];
    repeat: RepeatMode;
    weekdays: number[];
    interval: number;
    monthDay: number;
    untilDate: string;
}

function todayKey() {
    return dhakaDateKey(new Date());
}

function emptyForm(meta: NoticeBoardMeta): FormState {
    const firstCat = meta.categories.find((c) => !c.archived);
    const start = todayKey();
    return {
        title: "",
        categoryId: firstCat?.id ?? "",
        batchIds: [],
        startDate: start,
        startTime: "",
        endDate: "",
        endTime: "",
        allDay: false,
        location: "",
        onlineLink: "",
        assigneeIds: [],
        priority: "normal",
        pinned: false,
        description: "",
        emailEnabled: false,
        recipientIds: [],
        repeat: "none",
        weekdays: [weekdayOfKey(start)],
        interval: 1,
        monthDay: Number(start.slice(8, 10)),
        untilDate: "",
    };
}

/** Form → API input (without attachments / recurrence). */
function formToInput(form: FormState): NoticeEventInput {
    return {
        title: form.title.trim(),
        description: form.description,
        categoryId: form.categoryId,
        startDate: form.startDate,
        startTime: form.allDay ? null : form.startTime || null,
        endDate: form.endDate || null,
        endTime: form.allDay ? null : form.endTime || null,
        location: form.location.trim(),
        onlineLink: form.onlineLink.trim(),
        priority: form.priority,
        pinned: form.pinned,
        batchIds: form.batchIds,
        assigneeIds: form.assigneeIds,
        emailEnabled: form.emailEnabled,
        recipientIds: form.emailEnabled ? form.recipientIds : [],
    };
}

const TIME_KEYS = ["startDate", "startTime", "endDate", "endTime"] as const;
const sameValue = (a: unknown, b: unknown) =>
    Array.isArray(a) && Array.isArray(b) ? a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|") : a === b;

/** Fields of `next` that differ from `base`; the four time fields travel together. */
function changedFields(base: NoticeEventInput, next: NoticeEventInput): Partial<NoticeEventInput> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
        if (k === "attachments" || (TIME_KEYS as readonly string[]).includes(k)) continue;
        if (!sameValue((base as unknown as Record<string, unknown>)[k], v)) out[k] = v;
    }
    if (TIME_KEYS.some((k) => !sameValue(base[k] ?? null, next[k] ?? null))) {
        for (const k of TIME_KEYS) out[k] = next[k] ?? null;
    }
    // Recipients only mean something with email on; keep the pair consistent.
    if ("emailEnabled" in out && next.emailEnabled) out.recipientIds = next.recipientIds;
    return out as Partial<NoticeEventInput>;
}

function formFromEvent(ev: NoticeEventDetailDTO, duplicate: boolean): FormState {
    const start = new Date(ev.startAt);
    const end = ev.endAt ? new Date(ev.endAt) : null;
    const startDate = dhakaDateKey(start);
    const endDate = end ? dhakaDateKey(end) : "";
    return {
        title: duplicate ? `${ev.title} (কপি)` : ev.title,
        categoryId: ev.category.id,
        batchIds: ev.batches.map((b) => b.id),
        startDate,
        startTime: ev.allDay ? "" : dhakaTime(start),
        endDate: endDate === startDate ? "" : endDate,
        endTime: !ev.allDay && end ? dhakaTime(end) : "",
        allDay: ev.allDay,
        location: ev.location ?? "",
        onlineLink: ev.onlineLink ?? "",
        assigneeIds: ev.assignees.map((a) => a.id),
        priority: ev.priority,
        pinned: duplicate ? false : ev.pinned,
        description: ev.description ?? "",
        emailEnabled: ev.emailEnabled,
        recipientIds: (ev.recipients ?? []).map((r) => r.id),
        repeat: "none",
        weekdays: [weekdayOfKey(startDate)],
        interval: 1,
        monthDay: Number(startDate.slice(8, 10)),
        untilDate: "",
    };
}

function fmtSize(bytes: number) {
    if (bytes < 1024 * 1024) return `${toBnDigits(Math.max(1, Math.round(bytes / 1024)))} KB`;
    return `${toBnDigits((bytes / (1024 * 1024)).toFixed(1))} MB`;
}

export function EventFormModal({ open, onClose, onSaved, eventId, duplicateFromId, meta }: EventFormModalProps) {
    const isEdit = !!eventId;
    const sourceId = eventId || duplicateFromId || null;

    const [form, setForm] = useState<FormState>(() => emptyForm(meta));
    const [formKey, setFormKey] = useState(0);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [source, setSource] = useState<NoticeEventDetailDTO | null>(null);
    const [existing, setExisting] = useState<AttachmentDTO[]>([]);
    const [removeIds, setRemoveIds] = useState<string[]>([]);
    const [files, setFiles] = useState<PendingFile[]>([]);
    const [applyToSeries, setApplyToSeries] = useState<"this" | "following">("this");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [conflicts, setConflicts] = useState<ConflictDTO[]>([]);
    const [checking, setChecking] = useState(false);
    /** New events default to every staff member as recipient once the list arrives. */
    const recipientsInitialised = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const { staff, loading: staffLoading } = useStaff(open);

    const set = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
        setForm((f) => ({ ...f, [k]: v }));
        setErrors((e) => (e[k as string] ? { ...e, [k as string]: "" } : e));
    }, []);

    // (Re)initialise every time the modal opens.
    useEffect(() => {
        if (!open) return;
        setErrors({});
        setConflicts([]);
        setFiles([]);
        setRemoveIds([]);
        setExisting([]);
        setSource(null);
        setApplyToSeries("this");
        setLoadError(null);
        recipientsInitialised.current = false;
        if (!sourceId) {
            setForm(emptyForm(meta));
            setFormKey((k) => k + 1);
            return;
        }
        let alive = true;
        setLoading(true);
        noticeBoardApi
            .getEvent(sourceId)
            .then(({ event }) => {
                if (!alive) return;
                setSource(event);
                setForm(formFromEvent(event, !isEdit));
                if (isEdit) setExisting(event.attachments);
                // Editing keeps the stored recipients; a duplicate with email off gets the all-staff default.
                recipientsInitialised.current = isEdit || event.emailEnabled;
                setFormKey((k) => k + 1);
            })
            .catch((e) => alive && setLoadError(errMsg(e)))
            .finally(() => alive && setLoading(false));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, sourceId, isEdit]);

    useEffect(() => {
        if (!open || recipientsInitialised.current || staffLoading || staff.length === 0 || loading) return;
        recipientsInitialised.current = true;
        setForm((f) => ({ ...f, recipientIds: staff.map((s) => s.id) }));
    }, [open, staff, staffLoading, loading]);

    const categories = useMemo(
        () => meta.categories.filter((c) => !c.archived || c.id === form.categoryId),
        [meta.categories, form.categoryId]
    );
    const batchOptions = useMemo(
        () =>
            [...meta.batches]
                .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"))
                .map((b) => ({ id: b.id, label: b.name, sub: b.status === "active" ? undefined : b.status, muted: b.status !== "active" })),
        [meta.batches]
    );
    const staffOptions = useMemo(() => staff.map((s) => ({ id: s.id, label: s.displayName, sub: s.roleLabel })), [staff]);

    // ── Recurrence preview ───────────────────────────────────────────
    const occurrences = useMemo(() => {
        if (isEdit || form.repeat === "none" || !isDateKey(form.untilDate)) return null;
        return recurrenceDates(form.startDate, form.untilDate, {
            frequency: form.repeat,
            interval: form.interval,
            weekdays: form.weekdays,
            monthDay: form.monthDay,
        });
    }, [isEdit, form.repeat, form.startDate, form.untilDate, form.interval, form.weekdays, form.monthDay]);

    // ── Conflict check (debounced) ──────────────────────────────────
    const conflictUserIds = useMemo(() => {
        const ids = new Set(form.assigneeIds);
        if (form.emailEnabled) for (const id of form.recipientIds) ids.add(id);
        return [...ids];
    }, [form.assigneeIds, form.recipientIds, form.emailEnabled]);

    const conflictInput = useMemo(() => {
        if (!isDateKey(form.startDate)) return null;
        return {
            excludeEventId: isEdit ? eventId ?? undefined : undefined,
            startDate: form.startDate,
            startTime: form.allDay ? null : form.startTime || null,
            endDate: form.endDate || null,
            endTime: form.allDay ? null : form.endTime || null,
            userIds: conflictUserIds,
        };
    }, [form.startDate, form.startTime, form.endDate, form.endTime, form.allDay, conflictUserIds, isEdit, eventId]);

    const conflictKey = JSON.stringify(conflictInput);
    const runConflictCheck = useCallback(async (input: typeof conflictInput) => {
        if (!input) return [] as ConflictDTO[];
        try {
            const { conflicts: list } = await noticeBoardApi.conflicts(input);
            setConflicts(list);
            return list;
        } catch {
            return [] as ConflictDTO[]; // warnings are best-effort
        }
    }, []);

    useEffect(() => {
        if (!open || loading || !conflictInput) return;
        const t = setTimeout(async () => {
            setChecking(true);
            await runConflictCheck(conflictInput);
            setChecking(false);
        }, 700);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, loading, conflictKey, runConflictCheck]);

    // ── Files ───────────────────────────────────────────────────────
    const addFiles = (list: FileList | null) => {
        if (!list) return;
        for (const file of Array.from(list)) {
            const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
            if (!ALLOWED_EXT.has(ext)) {
                toast.error(`${file.name}: শুধু PDF, ছবি, Word বা Excel ফাইল দেওয়া যাবে।`);
                continue;
            }
            if (file.size > MAX_FILE_BYTES) {
                toast.error(`${file.name}: ফাইল ১০ MB-এর বেশি বড়।`);
                continue;
            }
            const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            setFiles((f) => [...f, { key, name: file.name, size: file.size, status: "uploading" }]);
            noticeBoardApi
                .upload(file)
                .then(({ attachment }) => setFiles((f) => f.map((p) => (p.key === key ? { ...p, status: "done", uploaded: attachment } : p))))
                .catch((e) => setFiles((f) => f.map((p) => (p.key === key ? { ...p, status: "error", error: errMsg(e) } : p))));
        }
        if (fileInput.current) fileInput.current.value = "";
    };

    // ── Validation + submit ─────────────────────────────────────────
    const validate = (): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!form.title.trim()) e.title = "শিরোনাম দিন।";
        else if (form.title.trim().length > 200) e.title = "শিরোনাম ২০০ অক্ষরের মধ্যে রাখুন।";
        if (!form.categoryId) e.categoryId = "একটি ক্যাটাগরি বাছাই করুন।";
        if (!isDateKey(form.startDate)) e.startDate = "শুরুর তারিখ দিন।";
        if (form.endDate && !isDateKey(form.endDate)) e.endDate = "সঠিক শেষের তারিখ দিন।";
        if (!form.allDay && form.endTime && !form.startTime) e.startTime = "শেষের সময় দিলে শুরুর সময়ও দিন।";
        if (!e.startDate && !e.endDate) {
            const endDate = form.endDate || form.startDate;
            if (endDate < form.startDate) e.endDate = "শেষের তারিখ শুরুর তারিখের আগে হতে পারে না।";
            else if (!form.allDay && form.startTime && form.endTime && endDate === form.startDate && form.endTime <= form.startTime)
                e.endTime = "শেষের সময় শুরুর সময়ের পরে হতে হবে।";
        }
        const link = form.onlineLink.trim();
        if (link && !/^https?:\/\/\S+$/i.test(link)) e.onlineLink = "লিংক http:// বা https:// দিয়ে শুরু হতে হবে।";
        if (!isEdit && form.repeat !== "none") {
            if (!isDateKey(form.untilDate)) e.untilDate = "পুনরাবৃত্তি কবে পর্যন্ত চলবে তা দিন।";
            else if (form.untilDate < form.startDate) e.untilDate = "শেষ তারিখ শুরুর তারিখের পরে হতে হবে।";
            else if (daysBetween(form.startDate, form.untilDate) > MAX_RECURRENCE_DAYS) e.untilDate = "পুনরাবৃত্তি সর্বোচ্চ ১ বছর পর্যন্ত রাখা যায়।";
            else if (occurrences && occurrences.length > MAX_OCCURRENCES) e.untilDate = `একবারে সর্বোচ্চ ${toBnDigits(MAX_OCCURRENCES)}টি প্রোগ্রাম তৈরি করা যায়।`;
            else if (occurrences && occurrences.length === 0) e.untilDate = "এই নিয়মে কোনো প্রোগ্রাম তৈরি হবে না।";
            if (form.repeat === "weekly" && form.weekdays.length === 0) e.weekdays = "অন্তত একটি দিন বাছাই করুন।";
            if (form.repeat === "monthly" && (form.monthDay < 1 || form.monthDay > 31)) e.monthDay = "১ থেকে ৩১ এর মধ্যে দিন দিন।";
        }
        return e;
    };

    const submit = async () => {
        const e = validate();
        if (Object.values(e).some(Boolean)) {
            setErrors(e);
            toast.error(Object.values(e).find(Boolean)!);
            return;
        }
        if (files.some((f) => f.status === "uploading")) {
            toast.error("ফাইল আপলোড শেষ হওয়া পর্যন্ত অপেক্ষা করুন।");
            return;
        }
        setSaving(true);
        try {
            const latestConflicts = await runConflictCheck(conflictInput);

            const input: NoticeEventInput = {
                ...formToInput(form),
                attachments: files.filter((f) => f.status === "done" && f.uploaded).map((f) => f.uploaded!),
            };

            let saved: NoticeEventDTO;
            if (isEdit && eventId) {
                // Send only what changed, so "this and following" doesn't overwrite
                // fields the user never touched on the other occurrences.
                const changed = source ? changedFields(formToInput(formFromEvent(source, false)), input) : input;
                const { event } = await noticeBoardApi.updateEvent(eventId, {
                    ...changed,
                    attachments: input.attachments,
                    removeAttachmentIds: removeIds,
                    ...(source?.seriesId ? { applyToSeries } : {}),
                });
                saved = event;
                toast.success("প্রোগ্রাম আপডেট হয়েছে");
            } else {
                if (form.repeat !== "none") {
                    input.recurrence = {
                        frequency: form.repeat,
                        interval: Math.max(1, form.interval),
                        ...(form.repeat === "weekly" ? { weekdays: [...form.weekdays].sort() } : { monthDay: form.monthDay }),
                        untilDate: form.untilDate,
                    };
                }
                const { event, created } = await noticeBoardApi.createEvent(input);
                saved = event;
                toast.success(created && created > 1 ? `মোট ${toBnDigits(created)}টি প্রোগ্রাম তৈরি হয়েছে` : "প্রোগ্রাম তৈরি হয়েছে");
            }
            if (latestConflicts.length) toast(`সতর্কতা: ${toBnDigits(latestConflicts.length)}টি সময়/ছুটির সংঘর্ষ আছে`, { icon: "⚠️" });
            onSaved(saved);
        } catch (err) {
            toast.error(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const title = isEdit ? "প্রোগ্রাম সম্পাদনা" : duplicateFromId ? "প্রোগ্রাম কপি করুন" : "নতুন প্রোগ্রাম / নোটিশ";
    const pendingUploads = files.some((f) => f.status === "uploading");

    const footer = (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:justify-end">
            <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                বাতিল
            </button>
            <button type="button" className={btnPrimary} onClick={submit} disabled={saving || loading || !!loadError || pendingUploads}>
                {saving && <Spinner />}
                {isEdit ? "পরিবর্তন সংরক্ষণ" : occurrences && occurrences.length > 1 ? `${toBnDigits(occurrences.length)}টি প্রোগ্রাম তৈরি করুন` : "সংরক্ষণ করুন"}
            </button>
        </div>
    );

    return (
        <EditorModal open={open} onClose={saving ? () => undefined : onClose} title={title} footer={footer} size="lg">
            {loading ? (
                <div className="py-16 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            ) : loadError ? (
                <div className="py-10 text-center text-sm text-red-600">{loadError}</div>
            ) : (
                <form
                    className="space-y-5"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void submit();
                    }}
                >
                    {/* Title */}
                    <div>
                        <label className={labelCls}>
                            শিরোনাম <span className="text-red-500">*</span>
                        </label>
                        <input
                            className={cn(inputCls, errors.title && "border-red-400")}
                            value={form.title}
                            onChange={(e) => set("title", e.target.value)}
                            placeholder="যেমন: ব্যাচ ১২ — ভাইভা"
                            maxLength={200}
                            autoFocus={!isEdit}
                        />
                        {errors.title && <p className="mt-1 text-xs text-red-600">{errors.title}</p>}
                    </div>

                    {/* Category */}
                    <div>
                        <label className={labelCls}>
                            ক্যাটাগরি <span className="text-red-500">*</span>
                        </label>
                        {categories.length === 0 ? (
                            <p className="text-sm text-amber-700">কোনো ক্যাটাগরি নেই — আগে ম্যানেজ পেজ থেকে ক্যাটাগরি যোগ করুন।</p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {categories.map((c) => {
                                    const on = form.categoryId === c.id;
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => set("categoryId", c.id)}
                                            className={cn(
                                                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm transition-colors",
                                                on ? "text-white shadow-sm" : "bg-white text-slate-700 hover:bg-slate-50"
                                            )}
                                            style={on ? { backgroundColor: c.color, borderColor: c.color } : { borderColor: `${c.color}66` }}
                                        >
                                            {!on && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />}
                                            {c.icon && <span>{c.icon}</span>}
                                            {c.name}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        {errors.categoryId && <p className="mt-1 text-xs text-red-600">{errors.categoryId}</p>}
                    </div>

                    {/* Batches */}
                    <div>
                        <label className={labelCls}>ব্যাচ (ঐচ্ছিক)</label>
                        <ChipMultiSelect options={batchOptions} value={form.batchIds} onChange={(v) => set("batchIds", v)} placeholder="কোনো ব্যাচ নয় (সবার জন্য)" />
                    </div>

                    {/* Date / time */}
                    <div className="rounded-xl border border-slate-200 p-3 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                                <CalendarClock className="w-4 h-4 text-slate-500" /> তারিখ ও সময়
                            </span>
                            <Switch checked={form.allDay} onChange={(v) => set("allDay", v)} label="সারাদিন" />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className={labelCls}>
                                    শুরুর তারিখ <span className="text-red-500">*</span>
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        type="date"
                                        className={cn(inputCls, errors.startDate && "border-red-400")}
                                        value={form.startDate}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            setForm((f) => ({
                                                ...f,
                                                startDate: v,
                                                ...(isDateKey(v) && f.repeat === "none" ? { weekdays: [weekdayOfKey(v)], monthDay: Number(v.slice(8, 10)) } : {}),
                                            }));
                                            setErrors((er) => ({ ...er, startDate: "", endDate: "" }));
                                        }}
                                    />
                                    {!form.allDay && (
                                        <div className="w-28 shrink-0">
                                            <input
                                            type="time"
                                            className={cn(inputCls, errors.startTime && "border-red-400")}
                                            value={form.startTime}
                                            onChange={(e) => set("startTime", e.target.value)}
                                            aria-label="শুরুর সময়"
                                        />
                                        </div>
                                    )}
                                </div>
                                {(errors.startDate || errors.startTime) && <p className="mt-1 text-xs text-red-600">{errors.startDate || errors.startTime}</p>}
                            </div>
                            <div>
                                <label className={labelCls}>শেষের তারিখ (ঐচ্ছিক)</label>
                                <div className="flex gap-2">
                                    <input
                                        type="date"
                                        className={cn(inputCls, errors.endDate && "border-red-400")}
                                        value={form.endDate}
                                        min={form.startDate || undefined}
                                        onChange={(e) => {
                                            set("endDate", e.target.value);
                                            setErrors((er) => ({ ...er, endTime: "" }));
                                        }}
                                    />
                                    {!form.allDay && (
                                        <div className="w-28 shrink-0">
                                            <input
                                            type="time"
                                            className={cn(inputCls, errors.endTime && "border-red-400")}
                                            value={form.endTime}
                                            onChange={(e) => set("endTime", e.target.value)}
                                            aria-label="শেষের সময়"
                                        />
                                        </div>
                                    )}
                                </div>
                                {(errors.endDate || errors.endTime) && <p className="mt-1 text-xs text-red-600">{errors.endDate || errors.endTime}</p>}
                            </div>
                        </div>
                        {!form.allDay && !form.startTime && <p className="text-xs text-slate-500">সময় না দিলে প্রোগ্রামটি সারাদিনের ধরা হবে।</p>}
                    </div>

                    {/* Recurrence (create only) */}
                    {!isEdit ? (
                        <RecurrenceSection form={form} set={set} setForm={setForm} errors={errors} occurrences={occurrences} />
                    ) : source?.seriesId ? (
                        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2">
                            <p className="text-sm text-sky-900 inline-flex items-center gap-1.5">
                                <Repeat className="w-4 h-4" /> এটি একটি পুনরাবৃত্ত প্রোগ্রামের অংশ। পরিবর্তন প্রযোজ্য হবে:
                            </p>
                            <div className="flex flex-wrap gap-4">
                                {([
                                    ["this", "শুধু এটি"],
                                    ["following", "এটি ও পরবর্তী সবগুলো"],
                                ] as const).map(([v, label]) => (
                                    <label key={v} className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                        <input type="radio" name="applyToSeries" checked={applyToSeries === v} onChange={() => setApplyToSeries(v)} className="accent-brand-600" />
                                        {label}
                                    </label>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    {/* Place / link */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>স্থান</label>
                            <div className="relative">
                                <MapPin className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input className={cn(inputCls, "pl-8")} value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="যেমন: কনফারেন্স রুম" />
                            </div>
                        </div>
                        <div>
                            <label className={labelCls}>অনলাইন লিংক</label>
                            <div className="relative">
                                <Link2 className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="url"
                                    inputMode="url"
                                    className={cn(inputCls, "pl-8", errors.onlineLink && "border-red-400")}
                                    value={form.onlineLink}
                                    onChange={(e) => set("onlineLink", e.target.value)}
                                    placeholder="https://meet.google.com/…"
                                />
                            </div>
                            {errors.onlineLink && <p className="mt-1 text-xs text-red-600">{errors.onlineLink}</p>}
                        </div>
                    </div>

                    {/* Assignees */}
                    <div>
                        <label className={labelCls}>দায়িত্বপ্রাপ্ত</label>
                        <ChipMultiSelect
                            options={staffOptions}
                            value={form.assigneeIds}
                            onChange={(v) => set("assigneeIds", v)}
                            placeholder={staffLoading ? "লোড হচ্ছে…" : "কাউকে দায়িত্ব দিন (ঐচ্ছিক)"}
                        />
                    </div>

                    {/* Priority + pin */}
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-6">
                        <div>
                            <label className={labelCls}>গুরুত্ব</label>
                            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                                {PRIORITIES.map((p) => (
                                    <button
                                        key={p.value}
                                        type="button"
                                        onClick={() => set("priority", p.value)}
                                        className={cn(
                                            "px-3 py-1.5 text-sm rounded-md border transition-colors",
                                            form.priority === p.value ? cn(p.cls, "font-semibold shadow-sm") : "border-transparent text-slate-500 hover:text-slate-700"
                                        )}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <Switch
                            checked={form.pinned}
                            onChange={(v) => set("pinned", v)}
                            label={
                                <span className="inline-flex items-center gap-1">
                                    <Pin className="w-4 h-4 text-slate-500" /> বোর্ডের উপরে পিন করুন
                                </span>
                            }
                            className="sm:pb-1.5"
                        />
                    </div>

                    {/* Description */}
                    <div>
                        <label className={labelCls}>বিবরণ</label>
                        <div className="rounded-lg border border-slate-300 overflow-hidden">
                            <RichTextEditor
                                key={formKey}
                                value={form.description}
                                onChange={(html) => setForm((f) => ({ ...f, description: html }))}
                                placeholder="বিস্তারিত লিখুন…"
                            />
                        </div>
                    </div>

                    {/* Files */}
                    <div>
                        <label className={labelCls}>ফাইল</label>
                        <div className="space-y-2">
                            {existing.map((a) => {
                                const removed = removeIds.includes(a.id);
                                return (
                                    <div key={a.id} className={cn("flex items-center gap-2 px-3 py-2 rounded-lg border text-sm", removed ? "border-red-200 bg-red-50/50" : "border-slate-200")}>
                                        <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                                        <a href={a.url} target="_blank" rel="noreferrer" className={cn("flex-1 min-w-0 truncate hover:underline", removed && "line-through text-slate-400")}>
                                            {a.fileName}
                                        </a>
                                        <span className="text-xs text-slate-400 shrink-0">{fmtSize(a.size)}</span>
                                        <button
                                            type="button"
                                            onClick={() => setRemoveIds((r) => (removed ? r.filter((x) => x !== a.id) : [...r, a.id]))}
                                            className="p-1 rounded hover:bg-slate-100 text-slate-500"
                                            title={removed ? "ফিরিয়ে আনুন" : "মুছে ফেলুন"}
                                        >
                                            {removed ? <Undo2 className="w-4 h-4" /> : <Trash2 className="w-4 h-4 text-red-500" />}
                                        </button>
                                    </div>
                                );
                            })}
                            {files.map((f) => (
                                <div key={f.key} className={cn("flex items-center gap-2 px-3 py-2 rounded-lg border text-sm", f.status === "error" ? "border-red-200 bg-red-50/50" : "border-slate-200")}>
                                    {f.status === "uploading" ? <Spinner className="w-4 h-4 text-brand-600 shrink-0" /> : <Paperclip className="w-4 h-4 text-slate-400 shrink-0" />}
                                    <span className="flex-1 min-w-0">
                                        <span className="block truncate">{f.name}</span>
                                        {f.status === "uploading" && <span className="block text-xs text-slate-400">আপলোড হচ্ছে…</span>}
                                        {f.status === "error" && <span className="block text-xs text-red-600">{f.error}</span>}
                                    </span>
                                    <span className="text-xs text-slate-400 shrink-0">{fmtSize(f.size)}</span>
                                    <button
                                        type="button"
                                        onClick={() => setFiles((list) => list.filter((x) => x.key !== f.key))}
                                        className="p-1 rounded hover:bg-slate-100"
                                        title="বাদ দিন"
                                        disabled={f.status === "uploading"}
                                    >
                                        <Trash2 className="w-4 h-4 text-red-500" />
                                    </button>
                                </div>
                            ))}
                            <button
                                type="button"
                                onClick={() => fileInput.current?.click()}
                                className="w-full flex items-center justify-center gap-2 px-3 py-3 rounded-lg border-2 border-dashed border-slate-300 text-sm text-slate-600 hover:border-brand-400 hover:bg-brand-50/40"
                            >
                                <Upload className="w-4 h-4" /> ফাইল যোগ করুন <span className="text-xs text-slate-400">(PDF, ছবি, Word, Excel · সর্বোচ্চ ১০ MB)</span>
                            </button>
                            <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => addFiles(e.target.files)} />
                        </div>
                    </div>

                    {/* Email */}
                    <EmailRecipientsSection
                        enabled={form.emailEnabled}
                        onEnabledChange={(v) => {
                            setForm((f) => ({
                                ...f,
                                emailEnabled: v,
                                recipientIds: v && f.recipientIds.length === 0 && staff.length ? staff.map((s) => s.id) : f.recipientIds,
                            }));
                        }}
                        staff={staff}
                        staffLoading={staffLoading}
                        recipientIds={form.recipientIds}
                        onRecipientsChange={(ids) => set("recipientIds", ids)}
                    />

                    {/* Conflicts */}
                    {(conflicts.length > 0 || checking) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                            <p className="text-sm font-semibold text-amber-900 inline-flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4" /> সতর্কতা {checking && <Spinner className="w-3 h-3 text-amber-600" />}
                            </p>
                            {conflicts.length > 0 && (
                                <ul className="mt-1.5 space-y-1 text-sm text-amber-900 list-disc pl-5">
                                    {conflicts.map((c, i) => (
                                        <li key={`${c.kind}-${c.eventId ?? c.userId ?? i}-${i}`}>{c.message}</li>
                                    ))}
                                </ul>
                            )}
                            {conflicts.length > 0 && <p className="mt-1.5 text-xs text-amber-700">এটি শুধু সতর্কতা — চাইলে তবুও সংরক্ষণ করতে পারেন।</p>}
                        </div>
                    )}
                    <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
                </form>
            )}
        </EditorModal>
    );
}

function RecurrenceSection({
    form,
    set,
    setForm,
    errors,
    occurrences,
}: {
    form: FormState;
    set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
    setForm: React.Dispatch<React.SetStateAction<FormState>>;
    errors: Record<string, string>;
    occurrences: string[] | null;
}) {
    const modes: [RepeatMode, string][] = [
        ["none", "পুনরাবৃত্তি নেই"],
        ["weekly", "সাপ্তাহিক"],
        ["monthly", "মাসিক"],
    ];
    const count = occurrences?.length ?? 0;
    return (
        <div className="rounded-xl border border-slate-200 p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 mr-1">
                    <Repeat className="w-4 h-4 text-slate-500" /> পুনরাবৃত্তি
                </span>
                {modes.map(([m, label]) => (
                    <button
                        key={m}
                        type="button"
                        onClick={() =>
                            setForm((f) => ({
                                ...f,
                                repeat: m,
                                ...(m !== "none" && isDateKey(f.startDate) && f.weekdays.length === 0 ? { weekdays: [weekdayOfKey(f.startDate)] } : {}),
                            }))
                        }
                        className={cn(
                            "px-3 py-1 rounded-full text-sm border",
                            form.repeat === m ? "bg-brand-600 border-brand-600 text-white" : "border-slate-300 text-slate-600 hover:bg-slate-50"
                        )}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {form.repeat === "weekly" && (
                <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                        {BN_WEEKDAYS_SHORT.map((d, i) => {
                            const on = form.weekdays.includes(i);
                            return (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => set("weekdays", on ? form.weekdays.filter((w) => w !== i) : [...form.weekdays, i])}
                                    className={cn(
                                        "h-9 min-w-[3rem] px-2 rounded-lg text-sm border",
                                        on ? "bg-brand-50 border-brand-500 text-brand-800 font-semibold" : "border-slate-300 text-slate-600 hover:bg-slate-50"
                                    )}
                                >
                                    {d}
                                </button>
                            );
                        })}
                    </div>
                    {errors.weekdays && <p className="text-xs text-red-600">{errors.weekdays}</p>}
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                        প্রতি
                        <input
                            type="number"
                            min={1}
                            max={12}
                            value={form.interval}
                            onChange={(e) => set("interval", Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                            className={cn(inputClsFixed, "w-20")}
                        />
                        সপ্তাহে
                    </label>
                </div>
            )}

            {form.repeat === "monthly" && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                    প্রতি
                    <input
                        type="number"
                        min={1}
                        max={12}
                        value={form.interval}
                        onChange={(e) => set("interval", Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                        className={cn(inputClsFixed, "w-20")}
                    />
                    মাসের
                    <input
                        type="number"
                        min={1}
                        max={31}
                        value={form.monthDay}
                        onChange={(e) => set("monthDay", Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                        className={cn(inputClsFixed, "w-20", errors.monthDay && "border-red-400")}
                    />
                    তারিখে
                    {form.monthDay > 28 && <span className="w-full text-xs text-slate-500">যে মাসে এই তারিখ নেই, সেই মাসে প্রোগ্রাম তৈরি হবে না।</span>}
                </div>
            )}

            {form.repeat !== "none" && (
                <div>
                    <label className={labelCls}>
                        কবে পর্যন্ত <span className="text-red-500">*</span>
                    </label>
                    <input
                        type="date"
                        className={cn(inputClsFixed, "w-full sm:w-56", errors.untilDate && "border-red-400")}
                        value={form.untilDate}
                        min={form.startDate || undefined}
                        onChange={(e) => set("untilDate", e.target.value)}
                    />
                    {errors.untilDate && <p className="mt-1 text-xs text-red-600">{errors.untilDate}</p>}
                    {occurrences && (
                        <p className={cn("mt-2 text-sm font-medium", count > MAX_OCCURRENCES || count === 0 ? "text-red-600" : "text-brand-700")}>
                            {count > MAX_OCCURRENCES
                                ? `${toBnDigits(MAX_OCCURRENCES)}টির বেশি প্রোগ্রাম হবে — শেষ তারিখ কমান।`
                                : `মোট ${toBnDigits(count)}টি প্রোগ্রাম তৈরি হবে`}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

export default EventFormModal;
