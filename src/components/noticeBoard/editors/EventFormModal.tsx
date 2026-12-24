"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
    AlertTriangle, Bell, CalendarClock, FileText, Link2, MapPin, Paperclip, Pin, Repeat, SlidersHorizontal, Trash2, Undo2, Upload, Users,
} from "lucide-react";
import RichTextEditor from "@/components/ui/RichTextEditor";
import { cn } from "@/lib/utils";
import { noticeBoardApi, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { kindConfig, type KindConfig } from "@/lib/noticeBoard/kinds";
import { EN_WEEKDAYS_SHORT, dhakaDateKey, dhakaTime, weekdayOfKey } from "@/lib/noticeBoard/time";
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
    { value: "normal", label: "Normal", cls: "border-slate-300 bg-white text-slate-700" },
    { value: "important", label: "Important", cls: "border-amber-300 bg-amber-50 text-amber-800" },
    { value: "urgent", label: "Urgent", cls: "border-red-300 bg-red-50 text-red-700" },
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx";
const ALLOWED_EXT = new Set(["pdf", "jpg", "jpeg", "png", "webp", "doc", "docx", "xls", "xlsx"]);
const LINK_RE = /^https?:\/\/\S+$/i;

type RepeatMode = "none" | "weekly" | "monthly";

interface PendingFile {
    key: string;
    name: string;
    size: number;
    status: "uploading" | "done" | "error";
    uploaded?: UploadedFileDTO;
    error?: string;
}

/**
 * One state for every kind. Fields the chosen kind doesn't use stay in the
 * state (so switching category back and forth keeps what was typed) but are
 * dropped by kindInput() when saving.
 *
 *  window:    startDate/startTime = Opens, endDate/endTime = Closes
 *  session:   startDate + startTime/endTime; endDate only when multiDay
 *  dateRange: startDate = From, endDate = To
 *  date:      startDate + optional startTime
 */
interface FormState {
    title: string;
    categoryId: string;
    batchIds: string[];
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    multiDay: boolean;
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
        multiDay: false,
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

type TimeInput = Pick<NoticeEventInput, "startDate" | "startTime" | "endDate" | "endTime">;

/** An end date equal to the start date means "same day" — send it as null (except for windows, whose closing date is always sent). */
function normTime(t: TimeInput, keepEndDate = false): TimeInput {
    const endDate = t.endDate && (keepEndDate || t.endDate !== t.startDate) ? t.endDate : null;
    return { startDate: t.startDate, startTime: t.startTime || null, endDate, endTime: t.startTime ? t.endTime || null : null };
}

/** The time fields the chosen kind sends. */
function kindTime(form: FormState, cfg: KindConfig): TimeInput {
    switch (cfg.timing) {
        case "window": {
            // Both times blank → all day. One given → fill the other so the window stays timed.
            const timed = !!(form.startTime || form.endTime);
            return normTime(
                {
                    startDate: form.startDate,
                    startTime: timed ? form.startTime || "00:00" : null,
                    endDate: form.endDate || null,
                    endTime: timed ? form.endTime || "23:59" : null,
                },
                true
            );
        }
        case "session":
            return normTime({
                startDate: form.startDate,
                startTime: form.startTime || null,
                endDate: form.multiDay ? form.endDate || null : null,
                endTime: form.endTime || null,
            });
        case "dateRange":
            return normTime({ startDate: form.startDate, startTime: null, endDate: form.endDate || null, endTime: null });
        case "date":
            return normTime({ startDate: form.startDate, startTime: form.startTime || null, endDate: null, endTime: null });
    }
}

/** Form → API input for the chosen kind (without attachments / recurrence). Fields the kind doesn't have are cleared. */
function kindInput(form: FormState, cfg: KindConfig): NoticeEventInput {
    return {
        title: form.title.trim(),
        description: form.description,
        categoryId: form.categoryId,
        ...kindTime(form, cfg),
        location: cfg.location ? form.location.trim() : "",
        onlineLink: cfg.link ? form.onlineLink.trim() : "",
        priority: cfg.priority ? form.priority : "normal",
        pinned: form.pinned,
        batchIds: form.batchIds,
        assigneeIds: cfg.responsible ? form.assigneeIds : [],
        emailEnabled: form.emailEnabled,
        recipientIds: form.emailEnabled ? form.recipientIds : [],
    };
}

/** The stored event as API input — the baseline for "send only what changed". */
function eventToInput(ev: NoticeEventDetailDTO): NoticeEventInput {
    const start = new Date(ev.startAt);
    const end = ev.endAt ? new Date(ev.endAt) : null;
    return {
        title: ev.title,
        description: ev.description ?? "",
        categoryId: ev.category.id,
        ...normTime({
            startDate: dhakaDateKey(start),
            startTime: ev.allDay ? null : dhakaTime(start),
            endDate: end ? dhakaDateKey(end) : null,
            endTime: !ev.allDay && end ? dhakaTime(end) : null,
        }),
        location: ev.location ?? "",
        onlineLink: ev.onlineLink ?? "",
        priority: ev.priority,
        pinned: ev.pinned,
        batchIds: ev.batches.map((b) => b.id),
        assigneeIds: ev.assignees.map((a) => a.id),
        emailEnabled: ev.emailEnabled,
        recipientIds: ev.emailEnabled ? (ev.recipients ?? []).map((r) => r.id) : [],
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
    // Compare with same-day end dates folded away, so a one-day window doesn't count as a time change.
    const a = normTime(base);
    const b = normTime(next);
    // A new category may have other timing rules (e.g. an application needs its closing date), so send the times too.
    if (base.categoryId !== next.categoryId || TIME_KEYS.some((k) => !sameValue(a[k] ?? null, b[k] ?? null))) {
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
    const multi = !!endDate && endDate !== startDate;
    return {
        title: duplicate ? `${ev.title} (copy)` : ev.title,
        categoryId: ev.category.id,
        batchIds: ev.batches.map((b) => b.id),
        startDate,
        startTime: ev.allDay ? "" : dhakaTime(start),
        // A one-day application window still shows its closing date.
        endDate: multi || ev.category.kind === "application" ? endDate || startDate : "",
        endTime: !ev.allDay && end ? dhakaTime(end) : "",
        multiDay: multi,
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
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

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
    const category = meta.categories.find((c) => c.id === form.categoryId) ?? source?.category ?? null;
    const cfg = kindConfig(category?.kind);
    const canRepeat = cfg.repeat && !isEdit;
    const repeat: RepeatMode = canRepeat ? form.repeat : "none";

    const batchOptions = useMemo(
        () =>
            meta.batches
                // Running batches, plus finished ones this program already has.
                .filter((b) => b.status === "active" || form.batchIds.includes(b.id) || !!source?.batches.some((x) => x.id === b.id))
                .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"))
                .map((b) => ({ id: b.id, label: b.name, sub: b.status === "active" ? undefined : b.status, muted: b.status !== "active" })),
        [meta.batches, form.batchIds, source]
    );
    const staffOptions = useMemo(() => staff.map((s) => ({ id: s.id, label: s.displayName, sub: s.roleLabel })), [staff]);

    // ── Recurrence preview ───────────────────────────────────────────
    const occurrences = useMemo(() => {
        if (repeat === "none" || !isDateKey(form.untilDate)) return null;
        return recurrenceDates(form.startDate, form.untilDate, {
            frequency: repeat,
            interval: form.interval,
            weekdays: form.weekdays,
            monthDay: form.monthDay,
        });
    }, [repeat, form.startDate, form.untilDate, form.interval, form.weekdays, form.monthDay]);

    // ── Conflict check (debounced) ──────────────────────────────────
    const conflictUserIds = useMemo(() => {
        const ids = new Set(cfg.responsible ? form.assigneeIds : []);
        if (form.emailEnabled) for (const id of form.recipientIds) ids.add(id);
        return [...ids];
    }, [cfg.responsible, form.assigneeIds, form.recipientIds, form.emailEnabled]);

    const time = kindTime(form, cfg);
    const timeKey = JSON.stringify(time);
    const conflictInput = useMemo(() => {
        const t = JSON.parse(timeKey) as TimeInput;
        if (!isDateKey(t.startDate)) return null;
        if (t.endDate && (!isDateKey(t.endDate) || t.endDate < t.startDate)) return null;
        return { excludeEventId: isEdit ? eventId ?? undefined : undefined, ...t, userIds: conflictUserIds };
    }, [timeKey, conflictUserIds, isEdit, eventId]);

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
                toast.error(`${file.name}: only PDF, image, Word or Excel files are allowed.`);
                continue;
            }
            if (file.size > MAX_FILE_BYTES) {
                toast.error(`${file.name}: file is larger than 10 MB.`);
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
        if (!form.title.trim()) e.title = "Enter a title.";
        else if (form.title.trim().length > 200) e.title = "Keep the title under 200 characters.";
        if (!form.categoryId) e.categoryId = "Choose a type.";

        switch (cfg.timing) {
            case "window":
                if (!isDateKey(form.startDate)) e.startDate = "Enter the opening date.";
                if (!isDateKey(form.endDate)) e.endDate = "Enter the closing date.";
                else if (!e.startDate) {
                    if (form.endDate < form.startDate) e.endDate = "Closing date can't be before the opening date.";
                    else if (form.endDate === form.startDate && form.startTime && form.endTime && form.endTime <= form.startTime)
                        e.endTime = "Closing time must be after the opening time.";
                }
                break;
            case "session": {
                if (!isDateKey(form.startDate)) e.startDate = "Enter the date.";
                // Older all-day entries can still be edited without adding a time.
                const legacyAllDay = isEdit && !!source?.allDay;
                if (!form.startTime && !(legacyAllDay && !form.endTime)) e.startTime = "Enter a start time.";
                if (form.multiDay) {
                    if (!isDateKey(form.endDate)) e.endDate = "Enter the end date.";
                    else if (!e.startDate && form.endDate < form.startDate) e.endDate = "End date can't be before the start date.";
                    if (form.startTime && !form.endTime && form.endDate !== form.startDate) e.endTime = "Enter an end time for a program over several days.";
                }
                const endDate = form.multiDay && isDateKey(form.endDate) ? form.endDate : form.startDate;
                if (!e.endDate && !e.endTime && form.startTime && form.endTime && endDate === form.startDate && form.endTime <= form.startTime)
                    e.endTime = "End time must be after the start time.";
                break;
            }
            case "dateRange":
                if (!isDateKey(form.startDate)) e.startDate = "Enter the start date.";
                if (form.endDate && !isDateKey(form.endDate)) e.endDate = "Enter a valid end date.";
                else if (form.endDate && !e.startDate && form.endDate < form.startDate) e.endDate = "'To' can't be before 'From'.";
                break;
            case "date":
                if (!isDateKey(form.startDate)) e.startDate = "Enter the date.";
                break;
        }

        const link = form.onlineLink.trim();
        if (cfg.link && link && !LINK_RE.test(link)) e.onlineLink = "Links must start with http:// or https://";

        if (repeat !== "none") {
            if (!isDateKey(form.untilDate)) e.untilDate = "Choose when the repeat ends.";
            else if (form.untilDate < form.startDate) e.untilDate = "'Repeat until' must be after the first date.";
            else if (daysBetween(form.startDate, form.untilDate) > MAX_RECURRENCE_DAYS) e.untilDate = "A series can run for at most one year.";
            else if (occurrences && occurrences.length > MAX_OCCURRENCES) e.untilDate = `At most ${MAX_OCCURRENCES} sessions can be created at once.`;
            else if (occurrences && occurrences.length === 0) e.untilDate = "This rule creates no sessions.";
            if (repeat === "weekly" && form.weekdays.length === 0) e.weekdays = "Pick at least one day.";
            if (repeat === "monthly" && (form.monthDay < 1 || form.monthDay > 31)) e.monthDay = "Day must be between 1 and 31.";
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
            toast.error("Wait for the files to finish uploading.");
            return;
        }
        setSaving(true);
        try {
            const latestConflicts = await runConflictCheck(conflictInput);

            const input: NoticeEventInput = {
                ...kindInput(form, cfg),
                attachments: files.filter((f) => f.status === "done" && f.uploaded).map((f) => f.uploaded!),
            };

            let saved: NoticeEventDTO;
            if (isEdit && eventId) {
                // Send only what changed, so "this and following" doesn't overwrite
                // fields the user never touched on the other sessions.
                const changed = source ? changedFields(eventToInput(source), input) : input;
                const { event } = await noticeBoardApi.updateEvent(eventId, {
                    ...changed,
                    attachments: input.attachments,
                    removeAttachmentIds: removeIds,
                    ...(source?.seriesId ? { applyToSeries } : {}),
                });
                saved = event;
                toast.success("Program updated");
            } else {
                if (repeat !== "none") {
                    input.recurrence = {
                        frequency: repeat,
                        interval: Math.max(1, form.interval),
                        ...(repeat === "weekly" ? { weekdays: [...form.weekdays].sort() } : { monthDay: form.monthDay }),
                        untilDate: form.untilDate,
                    };
                }
                const { event, created } = await noticeBoardApi.createEvent(input);
                saved = event;
                toast.success(created && created > 1 ? `${created} sessions created` : "Program created");
            }
            if (latestConflicts.length) toast(`Heads up: ${plural(latestConflicts.length, "clash")} with other programs or leave`, { icon: "⚠️" });
            onSaved(saved);
        } catch (err) {
            toast.error(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const title = isEdit ? "Edit program" : duplicateFromId ? "Duplicate program" : "New program";
    const pendingUploads = files.some((f) => f.status === "uploading");
    const err = (k: string) => (errors[k] ? <p className="mt-1 text-xs text-red-600">{errors[k]}</p> : null);
    const showWhere = !!cfg.link || cfg.location;

    const footer = (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:justify-end">
            <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                Cancel
            </button>
            <button type="button" className={btnPrimary} onClick={submit} disabled={saving || loading || !!loadError || pendingUploads}>
                {saving && <Spinner />}
                {isEdit ? "Save changes" : occurrences && occurrences.length > 1 ? `Create ${occurrences.length} sessions` : "Save"}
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
                    className="space-y-6"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void submit();
                    }}
                >
                    {/* Type, title, batch */}
                    <div className="space-y-4">
                        <div>
                            <label className={labelCls}>
                                Type <span className="text-red-500">*</span>
                            </label>
                            {categories.length === 0 ? (
                                <p className="text-sm text-amber-700">No categories yet — add one on the Manage page first.</p>
                            ) : (
                                <div className="flex flex-wrap gap-1.5">
                                    {categories.map((c) => {
                                        const on = form.categoryId === c.id;
                                        return (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onClick={() => set("categoryId", c.id)}
                                                aria-pressed={on}
                                                className={cn(
                                                    "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[13px] transition-colors",
                                                    on ? "text-white shadow-sm font-medium" : "bg-white text-slate-700 hover:bg-slate-50"
                                                )}
                                                style={on ? { backgroundColor: c.color, borderColor: c.color } : { borderColor: `${c.color}55` }}
                                            >
                                                {!on && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />}
                                                {c.icon && <span>{c.icon}</span>}
                                                {c.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            {category && (
                                <p className="mt-1.5 text-xs text-slate-500">
                                    <span className="font-medium text-slate-600">{cfg.label}</span> · {cfg.hint}
                                </p>
                            )}
                            {err("categoryId")}
                        </div>

                        <div>
                            <label className={labelCls}>
                                Title <span className="text-red-500">*</span>
                            </label>
                            <input
                                className={cn(inputCls, errors.title && "border-red-400")}
                                value={form.title}
                                onChange={(e) => set("title", e.target.value)}
                                placeholder={cfg.kind === "application" ? "e.g. Batch 12 — Application" : cfg.kind === "meeting" ? "e.g. Monthly staff meeting" : "e.g. Batch 12 — Viva"}
                                maxLength={200}
                                autoFocus={!isEdit}
                            />
                            {err("title")}
                        </div>

                        <div>
                            <label className={labelCls}>
                                Batch <span className="text-xs font-normal text-slate-400">(optional)</span>
                            </label>
                            <ChipMultiSelect options={batchOptions} value={form.batchIds} onChange={(v) => set("batchIds", v)} placeholder="All batches" />
                        </div>
                    </div>

                    {/* When */}
                    <Section title="When" icon={<CalendarClock className="w-3.5 h-3.5" />}>
                        <WhenFields form={form} setForm={setForm} set={set} cfg={cfg} errors={errors} setErrors={setErrors} />
                        {canRepeat && <RecurrenceFields form={form} set={set} setForm={setForm} errors={errors} occurrences={occurrences} />}
                        {isEdit && source?.seriesId && (
                            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2">
                                <p className="text-sm text-sky-900 inline-flex items-center gap-1.5">
                                    <Repeat className="w-4 h-4" /> This is part of a repeating series. Apply changes to:
                                </p>
                                <div className="flex flex-wrap gap-4">
                                    {([
                                        ["this", "This program only"],
                                        ["following", "This and following"],
                                    ] as const).map(([v, label]) => (
                                        <label key={v} className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                            <input type="radio" name="applyToSeries" checked={applyToSeries === v} onChange={() => setApplyToSeries(v)} className="accent-brand-600" />
                                            {label}
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </Section>

                    {/* Where / link */}
                    {showWhere && (
                        <Section title={cfg.location ? "Where" : "Link"} icon={cfg.location ? <MapPin className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}>
                            <div className={cn("grid grid-cols-1 gap-3", cfg.location && cfg.link && "sm:grid-cols-2")}>
                                {cfg.location && (
                                    <div>
                                        <label className={labelCls}>Venue / room</label>
                                        <div className="relative">
                                            <MapPin className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                            <input className={cn(inputCls, "pl-8")} value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="e.g. Conference room" />
                                        </div>
                                    </div>
                                )}
                                {cfg.link && (
                                    <div>
                                        <label className={labelCls}>{cfg.link.label}</label>
                                        <div className="relative">
                                            <Link2 className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                            <input
                                                type="url"
                                                inputMode="url"
                                                className={cn(inputCls, "pl-8", errors.onlineLink && "border-red-400")}
                                                value={form.onlineLink}
                                                onChange={(e) => set("onlineLink", e.target.value)}
                                                placeholder={cfg.link.placeholder}
                                            />
                                        </div>
                                        {err("onlineLink")}
                                        {cfg.kind === "application" && <p className="mt-1 text-xs text-slate-500">Anyone can open the application from this link.</p>}
                                    </div>
                                )}
                            </div>
                        </Section>
                    )}

                    {/* People */}
                    {cfg.responsible && (
                        <Section title="People" icon={<Users className="w-3.5 h-3.5" />}>
                            <div>
                                <label className={labelCls}>Responsible</label>
                                <ChipMultiSelect
                                    options={staffOptions}
                                    value={form.assigneeIds}
                                    onChange={(v) => set("assigneeIds", v)}
                                    placeholder={staffLoading ? "Loading…" : "Who is in charge? (optional)"}
                                    emptyText="No one found"
                                />
                            </div>
                        </Section>
                    )}

                    {/* Details */}
                    <Section title="Details" icon={<SlidersHorizontal className="w-3.5 h-3.5" />}>
                        <div>
                            <label className={labelCls}>Description</label>
                            <div className="rounded-lg border border-slate-300 overflow-hidden">
                                <RichTextEditor
                                    key={formKey}
                                    value={form.description}
                                    onChange={(html) => setForm((f) => ({ ...f, description: html }))}
                                    placeholder="Add details…"
                                />
                            </div>
                        </div>

                        <div>
                            <label className={labelCls}>Attachments</label>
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
                                                title={removed ? "Undo" : "Remove"}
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
                                            {f.status === "uploading" && <span className="block text-xs text-slate-400">Uploading…</span>}
                                            {f.status === "error" && <span className="block text-xs text-red-600">{f.error}</span>}
                                        </span>
                                        <span className="text-xs text-slate-400 shrink-0">{fmtSize(f.size)}</span>
                                        <button
                                            type="button"
                                            onClick={() => setFiles((list) => list.filter((x) => x.key !== f.key))}
                                            className="p-1 rounded hover:bg-slate-100"
                                            title="Remove"
                                            disabled={f.status === "uploading"}
                                        >
                                            <Trash2 className="w-4 h-4 text-red-500" />
                                        </button>
                                    </div>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => fileInput.current?.click()}
                                    className="w-full flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-3 rounded-lg border-2 border-dashed border-slate-300 text-sm text-slate-600 hover:border-brand-400 hover:bg-brand-50/40"
                                >
                                    <Upload className="w-4 h-4" /> Add files <span className="text-xs text-slate-400">(PDF, image, Word, Excel · up to 10 MB)</span>
                                </button>
                                <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => addFiles(e.target.files)} />
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-6">
                            {cfg.priority && (
                                <div>
                                    <label className={labelCls}>Priority</label>
                                    <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                                        {PRIORITIES.map((p) => (
                                            <button
                                                key={p.value}
                                                type="button"
                                                onClick={() => set("priority", p.value)}
                                                aria-pressed={form.priority === p.value}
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
                            )}
                            <Switch
                                checked={form.pinned}
                                onChange={(v) => set("pinned", v)}
                                label={
                                    <span className="inline-flex items-center gap-1">
                                        <Pin className="w-4 h-4 text-slate-500" /> Pin to top
                                    </span>
                                }
                                className={cfg.priority ? "sm:pb-1.5" : undefined}
                            />
                        </div>
                    </Section>

                    {/* Notifications */}
                    <Section title="Notifications" icon={<Bell className="w-3.5 h-3.5" />}>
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
                    </Section>

                    {/* Conflicts */}
                    {(conflicts.length > 0 || checking) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                            <p className="text-sm font-semibold text-amber-900 inline-flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4" /> {conflicts.length > 0 ? "Possible clashes" : "Checking for clashes"}{" "}
                                {checking && <Spinner className="w-3 h-3 text-amber-600" />}
                            </p>
                            {conflicts.length > 0 && (
                                <ul className="mt-1.5 space-y-1 text-sm text-amber-900 list-disc pl-5">
                                    {conflicts.map((c, i) => (
                                        <li key={`${c.kind}-${c.eventId ?? c.userId ?? i}-${i}`}>{c.message}</li>
                                    ))}
                                </ul>
                            )}
                            {conflicts.length > 0 && <p className="mt-1.5 text-xs text-amber-700">This is only a warning — you can still save.</p>}
                        </div>
                    )}
                    <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
                </form>
            )}
        </EditorModal>
    );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
    return (
        <section className="space-y-3 border-t border-slate-100 pt-5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {icon}
                {title}
            </h3>
            {children}
        </section>
    );
}

type SetFn = <K extends keyof FormState>(k: K, v: FormState[K]) => void;

function OptionalTag() {
    return <span className="text-xs font-normal text-slate-400">(optional)</span>;
}

/** The "When" inputs for the kind's timing. */
function WhenFields({
    form,
    setForm,
    set,
    cfg,
    errors,
    setErrors,
}: {
    form: FormState;
    setForm: React.Dispatch<React.SetStateAction<FormState>>;
    set: SetFn;
    cfg: KindConfig;
    errors: Record<string, string>;
    setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}) {
    const err = (...keys: string[]) => {
        const m = keys.map((k) => errors[k]).find(Boolean);
        return m ? <p className="mt-1 text-xs text-red-600">{m}</p> : null;
    };
    const req = <span className="text-red-500">*</span>;

    const onStartDate = (v: string) => {
        setForm((f) => ({
            ...f,
            startDate: v,
            ...(isDateKey(v) && f.repeat === "none" ? { weekdays: [weekdayOfKey(v)], monthDay: Number(v.slice(8, 10)) } : {}),
        }));
        setErrors((er) => ({ ...er, startDate: "", endDate: "" }));
    };
    const onEndDate = (v: string) => {
        set("endDate", v);
        setErrors((er) => ({ ...er, endTime: "" }));
    };

    const dateInput = (value: string, onChange: (v: string) => void, errKey: string, label: string, min?: string) => (
        <input
            type="date"
            className={cn(inputCls, errors[errKey] && "border-red-400")}
            value={value}
            min={min || undefined}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
        />
    );
    const timeInput = (key: "startTime" | "endTime", label: string) => (
        <input type="time" className={cn(inputCls, errors[key] && "border-red-400")} value={form[key]} onChange={(e) => set(key, e.target.value)} aria-label={label} />
    );

    if (cfg.timing === "window") {
        return (
            <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className={labelCls}>Opens {req}</label>
                        <div className="grid grid-cols-[1fr_7.5rem] gap-2">
                            {dateInput(form.startDate, onStartDate, "startDate", "Opening date")}
                            {timeInput("startTime", "Opening time (optional)")}
                        </div>
                        {err("startDate", "startTime")}
                    </div>
                    <div>
                        <label className={labelCls}>Closes {req}</label>
                        <div className="grid grid-cols-[1fr_7.5rem] gap-2">
                            {dateInput(form.endDate, onEndDate, "endDate", "Closing date", form.startDate)}
                            {timeInput("endTime", "Closing time (optional)")}
                        </div>
                        {err("endDate", "endTime")}
                    </div>
                </div>
                <p className="text-xs text-slate-500">Applications are open between these dates. Times are optional.</p>
            </div>
        );
    }

    if (cfg.timing === "dateRange") {
        return (
            <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className={labelCls}>From {req}</label>
                        {dateInput(form.startDate, onStartDate, "startDate", "From")}
                        {err("startDate")}
                    </div>
                    <div>
                        <label className={labelCls}>
                            To <OptionalTag />
                        </label>
                        {dateInput(form.endDate, onEndDate, "endDate", "To", form.startDate)}
                        {err("endDate")}
                    </div>
                </div>
                <p className="text-xs text-slate-500">Leave &quot;To&quot; empty for a single day.</p>
            </div>
        );
    }

    if (cfg.timing === "date") {
        return (
            <div className="grid grid-cols-[1fr_7.5rem] sm:grid-cols-[14rem_8rem] gap-2">
                <div>
                    <label className={labelCls}>Date {req}</label>
                    {dateInput(form.startDate, onStartDate, "startDate", "Date")}
                </div>
                <div>
                    <label className={labelCls}>
                        Time <OptionalTag />
                    </label>
                    {timeInput("startTime", "Time (optional)")}
                </div>
                <div className="col-span-2">{err("startDate", "startTime")}</div>
            </div>
        );
    }

    // session
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_8rem_8rem] gap-3">
                <div className="col-span-2 sm:col-span-1">
                    <label className={labelCls}>{form.multiDay ? "Start date" : "Date"} {req}</label>
                    {dateInput(form.startDate, onStartDate, "startDate", "Date")}
                    {err("startDate")}
                </div>
                <div>
                    <label className={labelCls}>Start time {req}</label>
                    {timeInput("startTime", "Start time")}
                    {err("startTime")}
                </div>
                <div>
                    <label className={labelCls}>End time</label>
                    {timeInput("endTime", "End time")}
                    {!form.multiDay && err("endTime")}
                </div>
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
                <input
                    type="checkbox"
                    className="w-4 h-4 accent-brand-600"
                    checked={form.multiDay}
                    onChange={(e) => {
                        const on = e.target.checked;
                        setForm((f) => ({ ...f, multiDay: on, endDate: on && !f.endDate ? f.startDate : f.endDate }));
                        setErrors((er) => ({ ...er, endDate: "", endTime: "" }));
                    }}
                />
                Runs over several days
            </label>
            {form.multiDay && (
                <div className="sm:max-w-xs">
                    <label className={labelCls}>End date {req}</label>
                    {dateInput(form.endDate, onEndDate, "endDate", "End date", form.startDate)}
                    {err("endDate", "endTime")}
                </div>
            )}
        </div>
    );
}

function RecurrenceFields({
    form,
    set,
    setForm,
    errors,
    occurrences,
}: {
    form: FormState;
    set: SetFn;
    setForm: React.Dispatch<React.SetStateAction<FormState>>;
    errors: Record<string, string>;
    occurrences: string[] | null;
}) {
    const count = occurrences?.length ?? 0;
    const intervalInput = (
        <input
            type="number"
            min={1}
            max={12}
            value={form.interval}
            onChange={(e) => set("interval", Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
            className={cn(inputClsFixed, "w-16")}
            aria-label="Interval"
        />
    );
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="nb-repeat" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Repeat className="w-4 h-4 text-slate-500" /> Repeat
                </label>
                <select
                    id="nb-repeat"
                    className={cn(inputClsFixed, "w-auto py-1.5")}
                    value={form.repeat}
                    onChange={(e) => {
                        const m = e.target.value as RepeatMode;
                        setForm((f) => ({
                            ...f,
                            repeat: m,
                            ...(m !== "none" && isDateKey(f.startDate) && f.weekdays.length === 0 ? { weekdays: [weekdayOfKey(f.startDate)] } : {}),
                        }));
                    }}
                >
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                </select>
            </div>

            {form.repeat !== "none" && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                    {form.repeat === "weekly" && (
                        <div className="space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                                {EN_WEEKDAYS_SHORT.map((d, i) => {
                                    const on = form.weekdays.includes(i);
                                    return (
                                        <button
                                            key={i}
                                            type="button"
                                            aria-pressed={on}
                                            onClick={() => set("weekdays", on ? form.weekdays.filter((w) => w !== i) : [...form.weekdays, i])}
                                            className={cn(
                                                "h-8 min-w-[2.75rem] px-2 rounded-lg text-sm border",
                                                on ? "bg-brand-50 border-brand-500 text-brand-800 font-semibold" : "bg-white border-slate-300 text-slate-600 hover:bg-slate-50"
                                            )}
                                        >
                                            {d}
                                        </button>
                                    );
                                })}
                            </div>
                            {errors.weekdays && <p className="text-xs text-red-600">{errors.weekdays}</p>}
                            <div className="flex items-center gap-2 text-sm text-slate-700">
                                Every {intervalInput} {form.interval === 1 ? "week" : "weeks"}
                            </div>
                        </div>
                    )}

                    {form.repeat === "monthly" && (
                        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                            Every {intervalInput} {form.interval === 1 ? "month" : "months"} on day
                            <input
                                type="number"
                                min={1}
                                max={31}
                                value={form.monthDay}
                                onChange={(e) => set("monthDay", Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                                className={cn(inputClsFixed, "w-16", errors.monthDay && "border-red-400")}
                                aria-label="Day of month"
                            />
                            {form.monthDay > 28 && <span className="w-full text-xs text-slate-500">Months without this day are skipped.</span>}
                        </div>
                    )}

                    <div>
                        <label className={labelCls}>
                            Repeat until <span className="text-red-500">*</span>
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
                                    ? `More than ${MAX_OCCURRENCES} sessions — choose an earlier end date.`
                                    : `Creates ${plural(count, "session")}`}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default EventFormModal;
