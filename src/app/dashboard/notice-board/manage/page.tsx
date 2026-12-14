"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import {
    Archive, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp, GripVertical, LayoutTemplate, Pencil, Plus, Sparkles, Tags, Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/contexts/ConfirmContext";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import { KIND_CONFIG, NOTICE_KINDS, kindConfig, type NoticeKind } from "@/lib/noticeBoard/kinds";
import type { NoticeCategoryDTO, TemplateStep, TimelineTemplateDTO } from "@/lib/noticeBoard/types";
import {
    EditorModal, Spinner, btnPrimary, btnSecondary, errMsg, inputCls, inputClsFixed, labelCls,
} from "@/components/noticeBoard/editors/shared";

type Tab = "categories" | "templates";

export default function NoticeBoardManagePage() {
    return (
        <Suspense
            fallback={
                <div className="py-20 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            }
        >
            <ManageInner />
        </Suspense>
    );
}

function ManageInner() {
    const router = useRouter();
    const params = useSearchParams();
    const tab: Tab = params.get("tab") === "templates" ? "templates" : "categories";
    const [canManage, setCanManage] = useState<boolean | null>(null);

    useEffect(() => {
        noticeBoardApi
            .meta()
            .then((m) => setCanManage(m.canManage))
            .catch(() => setCanManage(false));
    }, []);

    const setTab = (t: Tab) => router.replace(`/dashboard/notice-board/manage${t === "templates" ? "?tab=templates" : ""}`, { scroll: false });

    return (
        <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
            <div className="flex flex-col gap-2">
                <Link href="/dashboard/notice-board" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-700 w-fit">
                    <ArrowLeft className="w-4 h-4" /> Back to the notice board
                </Link>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-800">Manage notice board</h1>
                <p className="text-sm text-slate-500">Set up program categories and batch timeline templates.</p>
            </div>

            <div className="flex gap-1 border-b border-slate-200">
                {([
                    ["categories", "Categories", Tags],
                    ["templates", "Batch timeline templates", LayoutTemplate],
                ] as const).map(([key, label, Icon]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        className={cn(
                            "inline-flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors",
                            tab === key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-700"
                        )}
                    >
                        <Icon className="w-4 h-4" /> {label}
                    </button>
                ))}
            </div>

            {canManage === null ? (
                <div className="py-16 flex justify-center text-slate-400">
                    <Spinner className="w-6 h-6" />
                </div>
            ) : !canManage ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
                    You don't have permission to use this page. (Needs the Notice Board (Edit) permission.)
                </div>
            ) : tab === "categories" ? (
                <CategoriesTab />
            ) : (
                <TemplatesTab />
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════
// Categories
// ═══════════════════════════════════════════════════════════════════

const PALETTE = [
    "#16a34a", "#059669", "#0d9488", "#0ea5e9", "#2563eb", "#4f46e5", "#8b5cf6", "#d946ef",
    "#db2777", "#ef4444", "#f97316", "#f59e0b", "#ca8a04", "#65a30d", "#64748b", "#334155",
];
const EMOJIS = ["📝", "💻", "🎤", "📊", "🎓", "🤝", "🏖️", "📢", "📅", "🎉", "🏆", "📚", "🧪", "🛠️", "💼", "🔔", "🚌", "🏥"];

function CategoriesTab() {
    const confirm = useConfirm();
    const [list, setList] = useState<NoticeCategoryDTO[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [editing, setEditing] = useState<NoticeCategoryDTO | "new" | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(() => {
        noticeBoardApi
            .categories(true)
            .then(({ categories }) => {
                setList([...categories].sort((a, b) => a.sortOrder - b.sortOrder));
                setError(null);
            })
            .catch((e) => setError(errMsg(e)));
    }, []);
    useEffect(load, [load]);

    const persistOrder = async (next: NoticeCategoryDTO[], prev: NoticeCategoryDTO[]) => {
        setList(next);
        try {
            await noticeBoardApi.reorderCategories(next.map((c) => c.id));
        } catch (e) {
            setList(prev);
            toast.error(errMsg(e));
        }
    };

    const move = (from: number, to: number) => {
        if (!list || to < 0 || to >= list.length || from === to) return;
        const next = [...list];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        void persistOrder(next, list);
    };

    const onDragEnd = (r: DropResult) => {
        if (!r.destination) return;
        move(r.source.index, r.destination.index);
    };

    const toggleArchive = async (c: NoticeCategoryDTO) => {
        if (!c.archived) {
            const ok = await confirm({
                title: "Archive category",
                message: `"${c.name}" won't be available for new programs. Existing programs stay as they are. Continue?`,
                confirmText: "Archive",
                cancelText: "No",
                variant: "warning",
            });
            if (!ok) return;
        }
        setBusyId(c.id);
        try {
            const { category } = await noticeBoardApi.updateCategory(c.id, { archived: !c.archived });
            setList((l) => l?.map((x) => (x.id === c.id ? category : x)) ?? l);
            toast.success(category.archived ? "Category archived" : "Category restored");
        } catch (e) {
            toast.error(errMsg(e));
        } finally {
            setBusyId(null);
        }
    };

    if (error) return <p className="py-10 text-center text-sm text-red-600">{error}</p>;
    if (!list)
        return (
            <div className="py-16 flex justify-center text-slate-400">
                <Spinner className="w-6 h-6" />
            </div>
        );

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-slate-500">Drag or use the arrows to reorder — the board filters and the form follow this order.</p>
                <button type="button" className={btnPrimary} onClick={() => setEditing("new")}>
                    <Plus className="w-4 h-4" /> <span className="hidden sm:inline">New category</span>
                </button>
            </div>

            {list.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-400">No categories yet.</p>
            ) : (
                <DragDropContext onDragEnd={onDragEnd}>
                    <Droppable droppableId="categories">
                        {(drop) => (
                            <ul ref={drop.innerRef} {...drop.droppableProps} className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                                {list.map((c, i) => (
                                    <Draggable key={c.id} draggableId={c.id} index={i}>
                                        {(drag, snap) => (
                                            <li
                                                ref={drag.innerRef}
                                                {...drag.draggableProps}
                                                className={cn("flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-2.5 bg-white", snap.isDragging && "shadow-lg rounded-lg", c.archived && "bg-slate-50")}
                                            >
                                                <span {...drag.dragHandleProps} className="p-1 text-slate-300 hover:text-slate-500 cursor-grab" aria-label="Drag to reorder">
                                                    <GripVertical className="w-4 h-4" />
                                                </span>
                                                <span
                                                    className={cn("h-9 w-9 shrink-0 rounded-lg flex items-center justify-center text-lg", c.archived && "opacity-50")}
                                                    style={{ backgroundColor: `${c.color}22`, border: `1px solid ${c.color}` }}
                                                >
                                                    {c.icon || <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />}
                                                </span>
                                                <div className="flex-1 min-w-0">
                                                    <p className={cn("font-medium truncate", c.archived ? "text-slate-400 line-through" : "text-slate-800")}>{c.name}</p>
                                                    <div className="flex flex-wrap gap-1 mt-0.5">
                                                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-brand-50 text-brand-700">{kindConfig(c.kind).label}</span>
                                                        {c.isSystem && <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">Default</span>}
                                                        {c.archived && <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">Archived</span>}
                                                    </div>
                                                </div>
                                                <div className="hidden sm:flex items-center">
                                                    <IconBtn title="Move up" onClick={() => move(i, i - 1)} disabled={i === 0}>
                                                        <ArrowUp className="w-4 h-4" />
                                                    </IconBtn>
                                                    <IconBtn title="Move down" onClick={() => move(i, i + 1)} disabled={i === list.length - 1}>
                                                        <ArrowDown className="w-4 h-4" />
                                                    </IconBtn>
                                                </div>
                                                <IconBtn title="Edit" onClick={() => setEditing(c)}>
                                                    <Pencil className="w-4 h-4" />
                                                </IconBtn>
                                                <IconBtn title={c.archived ? "Restore" : "Archive"} onClick={() => toggleArchive(c)} disabled={busyId === c.id}>
                                                    {busyId === c.id ? <Spinner className="w-4 h-4" /> : c.archived ? <ArchiveRestore className="w-4 h-4 text-brand-600" /> : <Archive className="w-4 h-4 text-amber-600" />}
                                                </IconBtn>
                                            </li>
                                        )}
                                    </Draggable>
                                ))}
                                {drop.placeholder}
                            </ul>
                        )}
                    </Droppable>
                </DragDropContext>
            )}
            <p className="text-xs text-slate-400">Categories can't be deleted, only archived — so older programs keep their history.</p>

            <CategoryFormModal
                open={editing !== null}
                category={editing === "new" ? null : editing}
                onClose={() => setEditing(null)}
                onSaved={(cat) => {
                    setList((l) => {
                        if (!l) return l;
                        return l.some((x) => x.id === cat.id) ? l.map((x) => (x.id === cat.id ? cat : x)) : [...l, cat];
                    });
                    setEditing(null);
                }}
            />
        </div>
    );
}

function IconBtn({ children, onClick, title, disabled }: { children: React.ReactNode; onClick: () => void; title: string; disabled?: boolean }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            aria-label={title}
            disabled={disabled}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent"
        >
            {children}
        </button>
    );
}

function CategoryFormModal({
    open,
    category,
    onClose,
    onSaved,
}: {
    open: boolean;
    category: NoticeCategoryDTO | null;
    onClose: () => void;
    onSaved: (c: NoticeCategoryDTO) => void;
}) {
    const [name, setName] = useState("");
    const [color, setColor] = useState(PALETTE[0]);
    const [icon, setIcon] = useState("");
    const [kind, setKind] = useState<NoticeKind>("event");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setName(category?.name ?? "");
        setColor(category?.color ?? PALETTE[Math.floor(Math.random() * PALETTE.length)]);
        setIcon(category?.icon ?? "");
        setKind(category?.kind ?? "event");
        setError("");
    }, [open, category]);

    const submit = async () => {
        const n = name.trim();
        if (!n) return setError("Enter a name.");
        if (n.length > 60) return setError("Keep the name under 60 characters.");
        if (!/^#[0-9a-fA-F]{6}$/.test(color)) return setError("Pick a valid colour.");
        setSaving(true);
        try {
            const input = { name: n, color, icon: icon.trim(), kind };
            const { category: saved } = category ? await noticeBoardApi.updateCategory(category.id, input) : await noticeBoardApi.createCategory(input);
            toast.success(category ? "Category updated" : "Category created");
            onSaved(saved);
        } catch (e) {
            toast.error(errMsg(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <EditorModal
            open={open}
            onClose={onClose}
            title={category ? "Edit category" : "New category"}
            size="md"
            footer={
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                        Cancel
                    </button>
                    <button type="button" className={btnPrimary} onClick={submit} disabled={saving}>
                        {saving && <Spinner />} Save
                    </button>
                </div>
            }
        >
            <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                    <span className="text-xs text-slate-500">Preview:</span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm text-white" style={{ backgroundColor: color }}>
                        {icon && <span>{icon}</span>}
                        {name.trim() || "Category name"}
                    </span>
                </div>
                <div>
                    <label className={labelCls}>
                        Name <span className="text-red-500">*</span>
                    </label>
                    <input
                        autoFocus
                        className={cn(inputCls, error && !name.trim() && "border-red-400")}
                        value={name}
                        maxLength={60}
                        onChange={(e) => {
                            setName(e.target.value);
                            setError("");
                        }}
                        placeholder="e.g. Workshop"
                    />
                </div>
                <div>
                    <label className={labelCls}>Colour</label>
                    <div className="flex flex-wrap items-center gap-2">
                        {PALETTE.map((c) => (
                            <button
                                key={c}
                                type="button"
                                onClick={() => setColor(c)}
                                className={cn("h-8 w-8 rounded-full border-2 transition-transform", color.toLowerCase() === c ? "border-slate-800 scale-110" : "border-white shadow")}
                                style={{ backgroundColor: c }}
                                aria-label={c}
                            />
                        ))}
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 ml-1 cursor-pointer">
                            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 rounded border border-slate-300 cursor-pointer" />
                            Custom
                        </label>
                    </div>
                </div>
                <div>
                    <label className={labelCls}>Icon (emoji)</label>
                    <div className="flex items-center gap-2">
                        <input className={cn(inputClsFixed, "w-24 text-center text-lg")} value={icon} maxLength={8} onChange={(e) => setIcon(e.target.value)} placeholder="📌" />
                        <div className="flex flex-wrap gap-1">
                            {EMOJIS.map((em) => (
                                <button
                                    key={em}
                                    type="button"
                                    onClick={() => setIcon(em)}
                                    className={cn("h-8 w-8 rounded-lg text-lg hover:bg-slate-100", icon === em && "bg-brand-50 ring-1 ring-brand-400")}
                                >
                                    {em}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <div>
                    <label className={labelCls} htmlFor="nb-kind">
                        Form type
                    </label>
                    <select id="nb-kind" className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as NoticeKind)}>
                        {NOTICE_KINDS.map((k) => (
                            <option key={k} value={k}>
                                {KIND_CONFIG[k].label}
                            </option>
                        ))}
                    </select>
                    <p className="mt-1.5 text-xs text-slate-500">{KIND_CONFIG[kind].hint}</p>
                    <p className="mt-0.5 text-xs text-slate-400">Decides which fields a program of this category has.</p>
                </div>
                {error && <p className="text-sm text-red-600">{error}</p>}
            </div>
        </EditorModal>
    );
}

// ═══════════════════════════════════════════════════════════════════
// Templates
// ═══════════════════════════════════════════════════════════════════

const DEFAULT_STEPS: { title: string; category: string; kind: NoticeKind; days: number }[] = [
    { title: "{batch} — Application", category: "Application", kind: "application", days: 15 },
    { title: "{batch} — Online Exam", category: "Online Exam", kind: "exam", days: 1 },
    { title: "{batch} — Viva", category: "Viva", kind: "event", days: 1 },
    { title: "{batch} — Result", category: "Result", kind: "result", days: 1 },
    { title: "{batch} — Orientation / Class Start", category: "Orientation / Class Start", kind: "event", days: 1 },
];

function TemplatesTab() {
    const confirm = useConfirm();
    const [templates, setTemplates] = useState<TimelineTemplateDTO[] | null>(null);
    const [categories, setCategories] = useState<NoticeCategoryDTO[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [editing, setEditing] = useState<TimelineTemplateDTO | "new" | null>(null);
    const [creatingDefault, setCreatingDefault] = useState(false);

    const load = useCallback(() => {
        Promise.all([noticeBoardApi.templates(), noticeBoardApi.categories(true)])
            .then(([t, c]) => {
                setTemplates(t.templates);
                setCategories([...c.categories].sort((a, b) => a.sortOrder - b.sortOrder));
                setError(null);
            })
            .catch((e) => setError(errMsg(e)));
    }, []);
    useEffect(load, [load]);

    const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

    const createDefault = async () => {
        const active = categories.filter((c) => !c.archived);
        const fallback = active.find((c) => c.kind !== "meeting") ?? active[0];
        if (!fallback) {
            toast.error("Keep at least one active category first.");
            return;
        }
        const lower = (v: string) => v.trim().toLowerCase();
        const pick = (name: string, kind: NoticeKind) =>
            active.find((c) => lower(c.name) === lower(name)) ?? active.find((c) => c.kind === kind) ?? fallback;
        setCreatingDefault(true);
        try {
            const { template } = await noticeBoardApi.createTemplate({
                name: "Default batch timeline",
                steps: DEFAULT_STEPS.map((s) => ({ title: s.title, categoryId: pick(s.category, s.kind).id, durationDays: s.days, startTime: null, endTime: null })),
            });
            setTemplates((t) => [...(t ?? []), template]);
            toast.success("Default template created");
        } catch (e) {
            toast.error(errMsg(e));
        } finally {
            setCreatingDefault(false);
        }
    };

    const remove = async (t: TimelineTemplateDTO) => {
        const ok = await confirm({
            title: "Delete template?",
            message: `"${t.name}" will be deleted. Programs already created from it stay on the board.`,
            confirmText: "Delete",
            cancelText: "No",
            variant: "danger",
        });
        if (!ok) return;
        try {
            await noticeBoardApi.deleteTemplate(t.id);
            setTemplates((l) => l?.filter((x) => x.id !== t.id) ?? l);
            toast.success("Template deleted");
        } catch (e) {
            toast.error(errMsg(e));
        }
    };

    if (error) return <p className="py-10 text-center text-sm text-red-600">{error}</p>;
    if (!templates)
        return (
            <div className="py-16 flex justify-center text-slate-400">
                <Spinner className="w-6 h-6" />
            </div>
        );

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-slate-500">Use a template to put every step of a new batch — from application to class start — on the board at once.</p>
                <button type="button" className={btnPrimary} onClick={() => setEditing("new")}>
                    <Plus className="w-4 h-4" /> <span className="hidden sm:inline">New template</span>
                </button>
            </div>

            {templates.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed border-slate-200 py-10 px-4 text-center space-y-3">
                    <LayoutTemplate className="w-10 h-10 mx-auto text-slate-300" />
                    <p className="text-sm text-slate-600">No templates for this course yet.</p>
                    <p className="text-xs text-slate-400">Application (15 days) → Online Exam → Viva → Result → Orientation / Class Start</p>
                    <button type="button" className={btnPrimary} onClick={createDefault} disabled={creatingDefault}>
                        {creatingDefault ? <Spinner /> : <Sparkles className="w-4 h-4" />} Create default template
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {templates.map((t) => (
                        <div key={t.id} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-3">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <h3 className="font-semibold text-slate-800 truncate">{t.name}</h3>
                                    <p className="text-xs text-slate-500">
                                        {t.steps.length} step{t.steps.length === 1 ? "" : "s"} · {t.steps.reduce((s, x) => s + Math.max(1, x.durationDays), 0)} days in total
                                    </p>
                                </div>
                                <div className="flex shrink-0">
                                    <IconBtn title="Edit" onClick={() => setEditing(t)}>
                                        <Pencil className="w-4 h-4" />
                                    </IconBtn>
                                    <IconBtn title="Delete" onClick={() => remove(t)}>
                                        <Trash2 className="w-4 h-4 text-red-500" />
                                    </IconBtn>
                                </div>
                            </div>
                            <ol className="space-y-1.5">
                                {t.steps.map((s, i) => {
                                    const c = catById.get(s.categoryId);
                                    return (
                                        <li key={i} className="flex items-center gap-2 text-sm">
                                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: c?.color ?? "#94a3b8" }} />
                                            <span className="flex-1 min-w-0 truncate text-slate-700">{s.title}</span>
                                            <span className="text-xs text-slate-400 shrink-0">{Math.max(1, s.durationDays)} day{Math.max(1, s.durationDays) === 1 ? "" : "s"}</span>
                                        </li>
                                    );
                                })}
                            </ol>
                        </div>
                    ))}
                </div>
            )}

            <TemplateFormModal
                open={editing !== null}
                template={editing === "new" ? null : editing}
                categories={categories}
                onClose={() => setEditing(null)}
                onSaved={(t) => {
                    setTemplates((l) => (l ? (l.some((x) => x.id === t.id) ? l.map((x) => (x.id === t.id ? t : x)) : [...l, t]) : l));
                    setEditing(null);
                }}
            />
        </div>
    );
}

interface StepDraft extends Omit<TemplateStep, "startTime" | "endTime"> {
    key: string;
    startTime: string;
    endTime: string;
}

let stepSeq = 0;
const toDraft = (s: TemplateStep): StepDraft => ({ ...s, key: `s${++stepSeq}`, startTime: s.startTime ?? "", endTime: s.endTime ?? "" });

function TemplateFormModal({
    open,
    template,
    categories,
    onClose,
    onSaved,
}: {
    open: boolean;
    template: TimelineTemplateDTO | null;
    categories: NoticeCategoryDTO[];
    onClose: () => void;
    onSaved: (t: TimelineTemplateDTO) => void;
}) {
    const [name, setName] = useState("");
    const [steps, setSteps] = useState<StepDraft[]>([]);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const activeCats = categories.filter((c) => !c.archived);
    const defaultCat = activeCats.find((c) => c.kind !== "meeting")?.id ?? activeCats[0]?.id ?? "";

    useEffect(() => {
        if (!open) return;
        setName(template?.name ?? "");
        setSteps(
            template?.steps.length
                ? template.steps.map(toDraft)
                : [toDraft({ title: "{batch} — ", categoryId: defaultCat, durationDays: 1 })]
        );
        setErrors({});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, template]);

    const update = (key: string, patch: Partial<StepDraft>) => {
        setSteps((l) => l.map((s) => (s.key === key ? { ...s, ...patch } : s)));
        setErrors((e) => ({ ...e, [key]: "" }));
    };
    const move = (i: number, to: number) => {
        if (to < 0 || to >= steps.length) return;
        setSteps((l) => {
            const next = [...l];
            const [it] = next.splice(i, 1);
            next.splice(to, 0, it);
            return next;
        });
    };

    const submit = async () => {
        const e: Record<string, string> = {};
        if (!name.trim()) e.name = "Enter a template name.";
        if (steps.length === 0) e.steps = "Add at least one step.";
        for (const s of steps) {
            if (!s.title.trim()) e[s.key] = "Enter a step title.";
            else if (!s.categoryId) e[s.key] = "Choose a category.";
            else if (!Number.isInteger(s.durationDays) || s.durationDays < 1 || s.durationDays > 365) e[s.key] = "Duration must be 1 to 365 days.";
            else if (s.endTime && !s.startTime) e[s.key] = "Enter a start time when you give an end time.";
            else if (s.durationDays === 1 && s.startTime && s.endTime && s.endTime <= s.startTime) e[s.key] = "End time must be after the start time.";
        }
        if (Object.values(e).some(Boolean)) {
            setErrors(e);
            toast.error(Object.values(e).find(Boolean)!);
            return;
        }
        const input = {
            name: name.trim(),
            steps: steps.map<TemplateStep>((s) => ({
                title: s.title.trim(),
                categoryId: s.categoryId,
                durationDays: s.durationDays,
                startTime: s.startTime || null,
                endTime: s.startTime && s.endTime ? s.endTime : null,
            })),
        };
        setSaving(true);
        try {
            const { template: saved } = template ? await noticeBoardApi.updateTemplate(template.id, input) : await noticeBoardApi.createTemplate(input);
            toast.success(template ? "Template updated" : "Template created");
            onSaved(saved);
        } catch (err) {
            toast.error(errMsg(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <EditorModal
            open={open}
            onClose={onClose}
            title={template ? "Edit template" : "New template"}
            size="xl"
            footer={
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                        Cancel
                    </button>
                    <button type="button" className={btnPrimary} onClick={submit} disabled={saving}>
                        {saving && <Spinner />} Save
                    </button>
                </div>
            }
        >
            <div className="space-y-4">
                <div>
                    <label className={labelCls}>
                        Template name <span className="text-red-500">*</span>
                    </label>
                    <input
                        autoFocus
                        className={cn(inputCls, errors.name && "border-red-400")}
                        value={name}
                        maxLength={100}
                        onChange={(e) => {
                            setName(e.target.value);
                            setErrors((er) => ({ ...er, name: "" }));
                        }}
                        placeholder="e.g. New batch admission"
                    />
                    {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
                </div>

                <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-900">
                    Write <code className="px-1 rounded bg-white border border-sky-200">{"{batch}"}</code> in a title and it is replaced with the batch name when applied, e.g. &quot;{"{batch}"} — Viva&quot; → &quot;Batch 12 — Viva&quot;.
                </div>

                <div className="space-y-2">
                    {errors.steps && <p className="text-xs text-red-600">{errors.steps}</p>}
                    {steps.map((s, i) => (
                        <div key={s.key} className={cn("rounded-xl border p-3", errors[s.key] ? "border-red-300" : "border-slate-200")}>
                            <div className="flex items-start gap-2">
                                <div className="flex flex-col items-center shrink-0">
                                    <span className="h-7 w-7 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center">{i + 1}</span>
                                    <IconBtn title="Move up" onClick={() => move(i, i - 1)} disabled={i === 0}>
                                        <ArrowUp className="w-3.5 h-3.5" />
                                    </IconBtn>
                                    <IconBtn title="Move down" onClick={() => move(i, i + 1)} disabled={i === steps.length - 1}>
                                        <ArrowDown className="w-3.5 h-3.5" />
                                    </IconBtn>
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                    <input className={inputCls} value={s.title} onChange={(e) => update(s.key, { title: e.target.value })} placeholder="{batch} — Step name" aria-label="Step title" />
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        <div className="col-span-2 sm:col-span-1">
                                            <span className="block text-[11px] text-slate-500 mb-0.5">Category</span>
                                            <select className={inputCls} value={s.categoryId} onChange={(e) => update(s.key, { categoryId: e.target.value })}>
                                                <option value="">— Choose —</option>
                                                {categories
                                                    .filter((c) => !c.archived || c.id === s.categoryId)
                                                    .map((c) => (
                                                        <option key={c.id} value={c.id}>
                                                            {c.icon ? `${c.icon} ` : ""}
                                                            {c.name}
                                                            {c.archived ? " (archived)" : ""}
                                                        </option>
                                                    ))}
                                            </select>
                                        </div>
                                        <div className="col-span-2 sm:col-span-1">
                                            <span className="block text-[11px] text-slate-500 mb-0.5">Duration (days)</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={365}
                                                className={inputCls}
                                                value={s.durationDays}
                                                onChange={(e) => update(s.key, { durationDays: Math.max(1, Math.min(365, Math.floor(Number(e.target.value) || 1))) })}
                                            />
                                        </div>
                                        <div>
                                            <span className="block text-[11px] text-slate-500 mb-0.5">Start time (optional)</span>
                                            <input type="time" className={inputCls} value={s.startTime} onChange={(e) => update(s.key, { startTime: e.target.value })} />
                                        </div>
                                        <div>
                                            <span className="block text-[11px] text-slate-500 mb-0.5">End time (optional)</span>
                                            <input type="time" className={inputCls} value={s.endTime} onChange={(e) => update(s.key, { endTime: e.target.value })} />
                                        </div>
                                    </div>
                                    {errors[s.key] && <p className="text-xs text-red-600">{errors[s.key]}</p>}
                                </div>
                                <IconBtn title="Remove step" onClick={() => setSteps((l) => l.filter((x) => x.key !== s.key))}>
                                    <Trash2 className="w-4 h-4 text-red-500" />
                                </IconBtn>
                            </div>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => setSteps((l) => [...l, toDraft({ title: "{batch} — ", categoryId: defaultCat, durationDays: 1 })])}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border-2 border-dashed border-slate-300 text-sm text-slate-600 hover:border-brand-400 hover:bg-brand-50/40"
                    >
                        <Plus className="w-4 h-4" /> Add step
                    </button>
                </div>
            </div>
        </EditorModal>
    );
}
