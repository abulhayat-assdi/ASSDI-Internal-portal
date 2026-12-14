"use client";

import { CalendarRange, CalendarX2, FolderCog, Lock, Plus, Printer, SearchX } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { noticeBoardApi, type EventFilters, type NoticeBoardMeta } from "@/components/noticeBoard/api";
import { ApplyTemplateModal } from "@/components/noticeBoard/editors/ApplyTemplateModal";
import { CancelMeetingModal } from "@/components/noticeBoard/editors/CancelMeetingModal";
import { CompleteMeetingModal } from "@/components/noticeBoard/editors/CompleteMeetingModal";
import { EventFormModal } from "@/components/noticeBoard/editors/EventFormModal";
import { useAuth } from "@/contexts/AuthContext";
import { useCourseName } from "@/contexts/BrandingContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import type { ActionItemDTO, NoticeEventDTO, NoticeScope } from "@/lib/noticeBoard/types";
import BoardFilters, { type BoardFilterState, type TabCounts } from "./BoardFilters";
import type { EventCardActions } from "./EventCard";
import EventDrawer from "./EventDrawer";
import EventTimeline, { TimelineSkeleton } from "./EventTimeline";
import { ActionMenu } from "./Menu";
import MyTasks from "./MyTasks";
import PrintView, { type PrintGrouping } from "./PrintView";
import SeriesDeleteDialog from "./SeriesDeleteDialog";
import { BOARD_TABS, addDaysToKey, dhakaDateKey, enDate, keyDate, lastKeyOf, phaseOf, startKeyOf, type BoardTab } from "./utils";

const TABS: BoardTab[] = ["upcoming", "ongoing", "week", "finished", "all"];
const errText = (e: unknown, fallback = "Something went wrong. Please try again.") => (e instanceof Error && e.message) || fallback;

function readFilters(sp: URLSearchParams): BoardFilterState {
    const scope = sp.get("scope") as BoardTab | null;
    return {
        tab: scope && TABS.includes(scope) ? scope : "upcoming",
        categoryId: sp.get("category") ?? "",
        batchId: sp.get("batch") ?? "",
        q: sp.get("q") ?? "",
        mine: sp.get("mine") === "1",
        from: sp.get("from") ?? "",
        to: sp.get("to") ?? "",
    };
}

export default function NoticeBoardView() {
    const { userProfile, loading: authLoading } = useAuth();
    const isStudent = userProfile?.role === "student";
    const courseName = useCourseName();
    const confirm = useConfirm();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const filters = useMemo(() => readFilters(new URLSearchParams(searchParams.toString())), [searchParams]);
    const openEventId = searchParams.get("event");

    const [meta, setMeta] = useState<NoticeBoardMeta | null>(null);
    const [metaError, setMetaError] = useState("");
    const [events, setEvents] = useState<NoticeEventDTO[]>([]);
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState("");
    const [countEvents, setCountEvents] = useState<NoticeEventDTO[] | null>(null);
    const [tasks, setTasks] = useState<ActionItemDTO[]>([]);
    const [now, setNow] = useState(() => new Date());
    const [reloadKey, setReloadKey] = useState(0);
    const [drawerKey, setDrawerKey] = useState(0);

    // Modals
    const [form, setForm] = useState<{ eventId: string | null } | null>(null);
    const [completeId, setCompleteId] = useState<string | null>(null);
    const [cancelTarget, setCancelTarget] = useState<{ id: string; title: string } | null>(null);
    const [templateOpen, setTemplateOpen] = useState(false);
    const [seriesDelete, setSeriesDelete] = useState<NoticeEventDTO | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [printGrouping, setPrintGrouping] = useState<PrintGrouping>("week");

    // Status chips move with the clock.
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 60_000);
        return () => clearInterval(t);
    }, []);

    const todayKey = dhakaDateKey(now);
    const weekEndKey = addDaysToKey(todayKey, 6);

    // ── URL state ────────────────────────────────────────────
    const replaceParams = useCallback(
        (mutate: (p: URLSearchParams) => void) => {
            const p = new URLSearchParams(searchParams.toString());
            mutate(p);
            const qs = p.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [pathname, router, searchParams],
    );

    const setFilters = useCallback(
        (patch: Partial<BoardFilterState>) =>
            replaceParams((p) => {
                const next = { ...filters, ...patch };
                const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
                set("scope", next.tab === "upcoming" ? "" : next.tab);
                set("category", next.categoryId);
                set("batch", next.batchId);
                set("q", next.q.trim());
                set("mine", next.mine ? "1" : "");
                set("from", next.from);
                set("to", next.to);
            }),
        [filters, replaceParams],
    );

    const openEvent = useCallback((id: string) => replaceParams((p) => p.set("event", id)), [replaceParams]);
    const closeEvent = useCallback(() => replaceParams((p) => p.delete("event")), [replaceParams]);

    // ── Data ─────────────────────────────────────────────────
    useEffect(() => {
        if (authLoading || isStudent || !userProfile) return;
        noticeBoardApi
            .meta()
            .then(setMeta)
            .catch((e) => setMetaError(errText(e, "Couldn't load the notice board.")));
    }, [authLoading, isStudent, userProfile]);

    // Filters shared by the list and the tab counts.
    const baseFilters = useMemo<EventFilters>(
        () => ({
            categoryId: filters.categoryId || undefined,
            batchId: filters.batchId || undefined,
            q: filters.q || undefined,
            mine: filters.mine || undefined,
        }),
        [filters.categoryId, filters.batchId, filters.q, filters.mine],
    );

    const reqSeq = useRef(0);
    useEffect(() => {
        if (!meta) return;
        const seq = ++reqSeq.current;
        setLoading(true);
        setListError("");
        const f: EventFilters =
            filters.tab === "week"
                ? { ...baseFilters, scope: "all", from: todayKey, to: weekEndKey }
                : { ...baseFilters, scope: filters.tab, from: filters.from || undefined, to: filters.to || undefined };
        noticeBoardApi
            .listEvents(f)
            .then(({ events }) => seq === reqSeq.current && setEvents(events))
            .catch((e) => {
                if (seq !== reqSeq.current) return;
                setListError(errText(e, "Couldn't load programs."));
            })
            .finally(() => seq === reqSeq.current && setLoading(false));
        // todayKey/weekEndKey only change at midnight; the minute tick should not refetch.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [meta, filters.tab, filters.from, filters.to, baseFilters, reloadKey]);

    // Tab counts: everything not over before today, narrowed by the same filters.
    const countSeq = useRef(0);
    useEffect(() => {
        if (!meta) return;
        const seq = ++countSeq.current;
        noticeBoardApi
            .listEvents({ ...baseFilters, scope: "all", from: todayKey })
            .then(({ events }) => seq === countSeq.current && setCountEvents(events))
            .catch(() => seq === countSeq.current && setCountEvents(null));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [meta, baseFilters, reloadKey]);

    const loadTasks = useCallback(() => {
        noticeBoardApi
            .myTasks()
            .then(({ items }) => setTasks(items))
            .catch(() => {});
    }, []);
    useEffect(() => {
        if (meta) loadTasks();
    }, [meta, loadTasks]);

    const reloadAll = useCallback(() => {
        setReloadKey((k) => k + 1);
        setDrawerKey((k) => k + 1);
    }, []);

    const counts: TabCounts = useMemo(() => {
        if (!countEvents) return { upcoming: null, ongoing: null, week: null };
        let upcoming = 0;
        let ongoing = 0;
        let week = 0;
        for (const e of countEvents) {
            if (startKeyOf(e) <= weekEndKey && lastKeyOf(e) >= todayKey) week++;
            if (e.status !== "scheduled") continue;
            const ph = phaseOf(e, now).phase;
            if (ph === "upcoming") upcoming++;
            else if (ph === "ongoing") ongoing++;
        }
        return { upcoming, ongoing, week };
    }, [countEvents, now, todayKey, weekEndKey]);

    // ── Actions ──────────────────────────────────────────────
    const doDelete = async (e: NoticeEventDTO, series: "this" | "following") => {
        setDeleting(true);
        try {
            await noticeBoardApi.deleteEvent(e.id, series);
            toast.success(series === "following" ? "Programs deleted" : "Program deleted");
            if (openEventId === e.id) closeEvent();
            setSeriesDelete(null);
            reloadAll();
            loadTasks();
        } catch (err) {
            toast.error(errText(err, "Couldn't delete the program."));
        } finally {
            setDeleting(false);
        }
    };

    const actions: EventCardActions & {
        onReopen(e: NoticeEventDTO): void;
        onActionItemChanged(): void;
        onMinutesSaved(e: NoticeEventDTO): void;
    } = {
        onOpen: (e) => openEvent(e.id),
        onEdit: (e) => setForm({ eventId: e.id }),
        onDuplicate: async (e) => {
            try {
                const { event } = await noticeBoardApi.duplicate(e.id);
                toast.success("Copy created — edit it as needed");
                reloadAll();
                setForm({ eventId: event.id });
            } catch (err) {
                toast.error(errText(err, "Couldn't duplicate the program."));
            }
        },
        onPin: async (e) => {
            try {
                await noticeBoardApi.pin(e.id, !e.pinned);
                toast.success(e.pinned ? "Unpinned" : "Pinned to top");
                reloadAll();
            } catch (err) {
                toast.error(errText(err));
            }
        },
        onDelete: async (e) => {
            if (e.seriesId) {
                setSeriesDelete(e);
                return;
            }
            const ok = await confirm({
                title: "Delete program",
                message: `Delete "${e.title}"? This can't be undone.`,
                confirmText: "Delete",
                cancelText: "Cancel",
                variant: "danger",
            });
            if (ok) doDelete(e, "this");
        },
        onComplete: (e) => setCompleteId(e.id),
        onCancel: (e) => setCancelTarget({ id: e.id, title: e.title }),
        onReopen: async (e) => {
            const ok = await confirm({
                title: "Reopen program?",
                message: `"${e.title}" will go back to scheduled.`,
                confirmText: "Reopen",
                cancelText: "Not now",
                variant: "info",
            });
            if (!ok) return;
            try {
                await noticeBoardApi.reopen(e.id);
                toast.success("Program reopened");
                reloadAll();
            } catch (err) {
                toast.error(errText(err));
            }
        },
        onActionItemChanged: () => {
            loadTasks();
            setReloadKey((k) => k + 1);
        },
        onMinutesSaved: () => {
            reloadAll();
            loadTasks();
        },
    };

    const doPrint = (g: PrintGrouping) => {
        setPrintGrouping(g);
        // Let the portal re-render with the chosen grouping first.
        setTimeout(() => window.print(), 60);
    };

    const filterSummary = useMemo(() => {
        const parts: string[] = [BOARD_TABS.find((t) => t.value === filters.tab)?.label ?? ""];
        if (meta && filters.categoryId) parts.push(meta.categories.find((c) => c.id === filters.categoryId)?.name ?? "");
        if (meta && filters.batchId) parts.push(meta.batches.find((b) => b.id === filters.batchId)?.name ?? "");
        if (filters.tab !== "week" && filters.from) {
            const a = enDate(keyDate(filters.from));
            parts.push(filters.to && filters.to !== filters.from ? `${a} – ${enDate(keyDate(filters.to))}` : a);
        }
        if (filters.mine) parts.push("Mine");
        if (filters.q) parts.push(`"${filters.q}"`);
        return parts.filter(Boolean).join(" · ");
    }, [filters, meta]);

    // ── Render ───────────────────────────────────────────────
    if (!authLoading && isStudent) {
        return (
            <CenteredNote icon={<Lock className="h-6 w-6 text-slate-400" />} text="This page is only for teachers and admins." />
        );
    }

    if (metaError) {
        return (
            <CenteredNote icon={<CalendarX2 className="h-6 w-6 text-slate-400" />} text={metaError}>
                <button type="button" onClick={() => window.location.reload()} className="mt-4 text-sm font-medium text-emerald-700 hover:underline">
                    Try again
                </button>
            </CenteredNote>
        );
    }

    const canManage = !!meta?.canManage;
    const anyModalOpen = !!form || !!completeId || !!cancelTarget || templateOpen || !!seriesDelete;
    const filtered = Boolean(filters.categoryId || filters.batchId || filters.q || filters.mine || (filters.tab !== "week" && (filters.from || filters.to)));

    return (
        <div className="mx-auto max-w-5xl space-y-4">
            {/* Header */}
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">Notice Board</h1>
                    <p className="mt-1 text-sm text-slate-500">Applications, exams, meetings and other dates for the team</p>
                </div>
                {meta && (
                    <div className="flex items-center gap-1.5">
                        {canManage ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setForm({ eventId: null })}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                                >
                                    <Plus className="h-4 w-4" /> New program
                                </button>
                                <ActionMenu
                                    label="More options"
                                    width="w-56"
                                    triggerClassName="h-9 w-9 border border-slate-200 bg-white"
                                    items={[
                                        { label: "Batch timeline", icon: <CalendarRange className="h-4 w-4" />, onSelect: () => setTemplateOpen(true) },
                                        { label: "Manage categories", icon: <FolderCog className="h-4 w-4" />, onSelect: () => router.push("/dashboard/notice-board/manage") },
                                        "divider",
                                        { label: "Print week", icon: <Printer className="h-4 w-4" />, onSelect: () => doPrint("week") },
                                        { label: "Print month", icon: <Printer className="h-4 w-4" />, onSelect: () => doPrint("month") },
                                    ]}
                                />
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={() => doPrint("week")}
                                aria-label="Print"
                                title="Print / save as PDF"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                            >
                                <Printer className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                )}
            </header>

            {meta ? (
                <BoardFilters meta={meta} value={filters} counts={counts} onChange={setFilters} />
            ) : (
                <div className="h-[54px] animate-pulse rounded-xl border border-slate-200 bg-white" />
            )}

            {meta && <MyTasks items={tasks} onChanged={setTasks} onOpenEvent={openEvent} />}

            <div className="pt-1">
                {!meta || loading ? (
                    <TimelineSkeleton />
                ) : listError ? (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center text-sm text-red-700">
                        {listError}
                        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="ml-2 font-medium underline">
                            Try again
                        </button>
                    </div>
                ) : events.length === 0 ? (
                    <EmptyState
                        tab={filters.tab}
                        filtered={filtered}
                        canManage={canManage}
                        onCreate={() => setForm({ eventId: null })}
                        onClear={() => setFilters({ categoryId: "", batchId: "", q: "", mine: false, from: "", to: "" })}
                    />
                ) : (
                    <EventTimeline
                        events={events}
                        now={now}
                        scope={(filters.tab === "week" ? "all" : filters.tab) as NoticeScope}
                        canManage={canManage}
                        actions={actions}
                    />
                )}
            </div>

            {meta && (
                <>
                    <EventDrawer
                        eventId={openEventId}
                        meta={meta}
                        refreshKey={drawerKey}
                        onClose={closeEvent}
                        actions={actions}
                        suspendEscape={anyModalOpen}
                    />

                    {form && (
                        <EventFormModal
                            open
                            meta={meta}
                            eventId={form.eventId}
                            onClose={() => setForm(null)}
                            onSaved={() => {
                                setForm(null);
                                reloadAll();
                            }}
                        />
                    )}
                    {completeId && (
                        <CompleteMeetingModal
                            open
                            meta={meta}
                            eventId={completeId}
                            onClose={() => setCompleteId(null)}
                            onDone={() => {
                                setCompleteId(null);
                                reloadAll();
                                loadTasks();
                            }}
                        />
                    )}
                    {cancelTarget && (
                        <CancelMeetingModal
                            open
                            eventId={cancelTarget.id}
                            eventTitle={cancelTarget.title}
                            onClose={() => setCancelTarget(null)}
                            onDone={() => {
                                setCancelTarget(null);
                                reloadAll();
                            }}
                        />
                    )}
                    {templateOpen && (
                        <ApplyTemplateModal
                            open
                            meta={meta}
                            onClose={() => setTemplateOpen(false)}
                            onDone={() => {
                                setTemplateOpen(false);
                                reloadAll();
                            }}
                        />
                    )}
                    {seriesDelete && (
                        <SeriesDeleteDialog
                            title={seriesDelete.title}
                            busy={deleting}
                            onClose={() => setSeriesDelete(null)}
                            onChoose={(s) => doDelete(seriesDelete, s)}
                        />
                    )}

                    <PrintView events={events} grouping={printGrouping} filterSummary={filterSummary} courseTitle={courseName} />
                </>
            )}
        </div>
    );
}

function CenteredNote({ icon, text, children }: { icon: React.ReactNode; text: string; children?: React.ReactNode }) {
    return (
        <div className="mx-auto max-w-md py-24 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">{icon}</div>
            <p className="mt-4 text-sm text-slate-600">{text}</p>
            {children}
        </div>
    );
}

const EMPTY_TEXT: Record<BoardTab, string> = {
    upcoming: "Nothing scheduled ahead.",
    ongoing: "Nothing is running right now.",
    week: "Nothing on in the next 7 days.",
    finished: "No past programs yet.",
    all: "No programs have been added yet.",
};

function EmptyState({
    tab,
    filtered,
    canManage,
    onCreate,
    onClear,
}: {
    tab: BoardTab;
    filtered: boolean;
    canManage: boolean;
    onCreate(): void;
    onClear(): void;
}) {
    return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                {filtered ? <SearchX className="h-6 w-6 text-slate-400" /> : <CalendarX2 className="h-6 w-6 text-slate-400" />}
            </div>
            <p className="mt-4 text-sm font-medium text-slate-700">{filtered ? "No programs match these filters." : EMPTY_TEXT[tab]}</p>
            {filtered ? (
                <button type="button" onClick={onClear} className="mt-3 text-sm font-medium text-emerald-700 hover:underline">
                    Clear filters
                </button>
            ) : (
                canManage &&
                tab !== "finished" && (
                    <button
                        type="button"
                        onClick={onCreate}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                    >
                        <Plus className="h-4 w-4" /> New program
                    </button>
                )
            )}
        </div>
    );
}
