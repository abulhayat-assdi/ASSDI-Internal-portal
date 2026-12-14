"use client";

import { CalendarRange, FolderCog, MoreHorizontal, Plus, Printer } from "lucide-react";
import Link from "next/link";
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
import BoardFilters, { type BoardFilterState } from "./BoardFilters";
import type { EventCardActions } from "./EventCard";
import EventDrawer from "./EventDrawer";
import EventTimeline, { TimelineSkeleton } from "./EventTimeline";
import MyTasks from "./MyTasks";
import PrintView, { type PrintGrouping } from "./PrintView";
import SeriesDeleteDialog from "./SeriesDeleteDialog";
import SummaryCards, { type SummaryCounts, type SummaryKey } from "./SummaryCards";
import { SCOPE_TABS, addDaysToKey, bnDate, dhakaDateKey, lastKeyOf, phaseOf, startKeyOf, toBnDigits } from "./utils";

const SCOPES: NoticeScope[] = ["upcoming", "ongoing", "finished", "all"];
const errText = (e: unknown, fallback = "কিছু একটা সমস্যা হয়েছে") => (e instanceof Error && e.message) || fallback;

function readFilters(sp: URLSearchParams): BoardFilterState {
    const scope = sp.get("scope") as NoticeScope | null;
    return {
        scope: scope && SCOPES.includes(scope) ? scope : "upcoming",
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
    const [summaryEvents, setSummaryEvents] = useState<NoticeEventDTO[]>([]);
    const [summaryLoading, setSummaryLoading] = useState(true);
    const [tasks, setTasks] = useState<ActionItemDTO[]>([]);
    const [tasksLoading, setTasksLoading] = useState(true);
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

    // Phase chips move with the clock.
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 60_000);
        return () => clearInterval(t);
    }, []);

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
                set("scope", next.scope === "upcoming" ? "" : next.scope);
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
            .catch((e) => setMetaError(errText(e, "নোটিশ বোর্ড লোড করা যায়নি")));
    }, [authLoading, isStudent, userProfile]);

    const reqSeq = useRef(0);
    useEffect(() => {
        if (!meta) return;
        const seq = ++reqSeq.current;
        setLoading(true);
        setListError("");
        const f: EventFilters = {
            scope: filters.scope,
            categoryId: filters.categoryId || undefined,
            batchId: filters.batchId || undefined,
            q: filters.q || undefined,
            mine: filters.mine || undefined,
            from: filters.from || undefined,
            to: filters.to || undefined,
        };
        noticeBoardApi
            .listEvents(f)
            .then(({ events }) => seq === reqSeq.current && setEvents(events))
            .catch((e) => {
                if (seq !== reqSeq.current) return;
                setListError(errText(e, "প্রোগ্রাম লোড করা যায়নি"));
                toast.error(errText(e, "প্রোগ্রাম লোড করা যায়নি"));
            })
            .finally(() => seq === reqSeq.current && setLoading(false));
    }, [meta, filters, reloadKey]);

    // Summary is course-wide (not narrowed by the filters).
    useEffect(() => {
        if (!meta) return;
        let alive = true;
        Promise.all([noticeBoardApi.listEvents({ scope: "upcoming" }), noticeBoardApi.listEvents({ scope: "ongoing" })])
            .then(([a, b]) => {
                if (!alive) return;
                const byId = new Map<string, NoticeEventDTO>();
                for (const e of [...a.events, ...b.events]) byId.set(e.id, e);
                setSummaryEvents([...byId.values()].filter((e) => e.status !== "cancelled"));
            })
            .catch(() => {})
            .finally(() => alive && setSummaryLoading(false));
        return () => {
            alive = false;
        };
    }, [meta, reloadKey]);

    const loadTasks = useCallback(() => {
        noticeBoardApi
            .myTasks()
            .then(({ items }) => setTasks(items))
            .catch(() => {})
            .finally(() => setTasksLoading(false));
    }, []);
    useEffect(() => {
        if (meta) loadTasks();
    }, [meta, loadTasks]);

    const reloadAll = useCallback(() => {
        setReloadKey((k) => k + 1);
        setDrawerKey((k) => k + 1);
    }, []);

    // ── Summary ──────────────────────────────────────────────
    const todayKey = dhakaDateKey(now);
    const weekEndKey = addDaysToKey(todayKey, 6);
    const counts: SummaryCounts = useMemo(() => {
        const c = { today: 0, ongoing: 0, week: 0, upcoming: 0 };
        for (const e of summaryEvents) {
            const ph = phaseOf(e, now);
            const sk = startKeyOf(e);
            if (ph.phase === "finished") continue;
            if (sk <= todayKey && lastKeyOf(e) >= todayKey) c.today++;
            if (ph.phase === "ongoing") c.ongoing++;
            if (ph.phase === "upcoming") {
                c.upcoming++;
                if (sk <= weekEndKey) c.week++;
            }
        }
        return c;
    }, [summaryEvents, now, todayKey, weekEndKey]);

    const activeSummary: SummaryKey | null = (() => {
        const { scope, from, to } = filters;
        if (scope === "all" && from === todayKey && to === todayKey) return "today";
        if (scope === "upcoming" && from === todayKey && to === weekEndKey) return "week";
        if (!from && !to && scope === "ongoing") return "ongoing";
        if (!from && !to && scope === "upcoming") return "upcoming";
        return null;
    })();

    const pickSummary = (k: SummaryKey) => {
        if (k === "today") setFilters({ scope: "all", from: todayKey, to: todayKey });
        else if (k === "week") setFilters({ scope: "upcoming", from: todayKey, to: weekEndKey });
        else setFilters({ scope: k, from: "", to: "" });
    };

    // ── Actions ──────────────────────────────────────────────
    const doDelete = async (e: NoticeEventDTO, series: "this" | "following") => {
        setDeleting(true);
        try {
            await noticeBoardApi.deleteEvent(e.id, series);
            toast.success(series === "following" ? "প্রোগ্রামগুলো মুছে ফেলা হয়েছে" : "প্রোগ্রামটি মুছে ফেলা হয়েছে");
            if (openEventId === e.id) closeEvent();
            setSeriesDelete(null);
            reloadAll();
            loadTasks();
        } catch (err) {
            toast.error(errText(err, "মুছে ফেলা যায়নি"));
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
                toast.success("কপি তৈরি হয়েছে — প্রয়োজনমতো এডিট করুন");
                reloadAll();
                setForm({ eventId: event.id });
            } catch (err) {
                toast.error(errText(err, "ডুপ্লিকেট করা যায়নি"));
            }
        },
        onPin: async (e) => {
            try {
                await noticeBoardApi.pin(e.id, !e.pinned);
                toast.success(e.pinned ? "আনপিন করা হয়েছে" : "পিন করা হয়েছে");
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
                title: "প্রোগ্রাম মুছুন",
                message: `"${e.title}" মুছে ফেলতে চান? এটি আর ফেরত আনা যাবে না।`,
                confirmText: "মুছুন",
                cancelText: "বাতিল",
                variant: "danger",
            });
            if (ok) doDelete(e, "this");
        },
        onComplete: (e) => setCompleteId(e.id),
        onCancel: (e) => setCancelTarget({ id: e.id, title: e.title }),
        onReopen: async (e) => {
            const ok = await confirm({
                title: "আবার চালু করবেন?",
                message: `"${e.title}" আবার নির্ধারিত অবস্থায় ফিরবে।`,
                confirmText: "আবার চালু",
                cancelText: "না",
                variant: "info",
            });
            if (!ok) return;
            try {
                await noticeBoardApi.reopen(e.id);
                toast.success("আবার চালু করা হয়েছে");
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
        const parts: string[] = [SCOPE_TABS.find((t) => t.value === filters.scope)?.label ?? ""];
        if (meta && filters.categoryId) parts.push(meta.categories.find((c) => c.id === filters.categoryId)?.name ?? "");
        if (meta && filters.batchId) parts.push(meta.batches.find((b) => b.id === filters.batchId)?.name ?? "");
        if (filters.from) parts.push(`${bnDate(new Date(`${filters.from}T00:00:00+06:00`))}${filters.to && filters.to !== filters.from ? ` – ${bnDate(new Date(`${filters.to}T00:00:00+06:00`))}` : ""}`);
        if (filters.mine) parts.push("আমার");
        if (filters.q) parts.push(`"${filters.q}"`);
        return parts.filter(Boolean).join(" · ");
    }, [filters, meta]);

    // ── Render ───────────────────────────────────────────────
    if (!authLoading && isStudent) {
        return (
            <div className="mx-auto max-w-lg py-20 text-center">
                <p className="text-4xl">🔒</p>
                <p className="mt-3 text-slate-600">এই পাতাটি শুধু শিক্ষক ও অ্যাডমিনদের জন্য।</p>
            </div>
        );
    }

    if (metaError) {
        return (
            <div className="mx-auto max-w-lg py-20 text-center">
                <p className="text-4xl">⚠️</p>
                <p className="mt-3 text-slate-600">{metaError}</p>
                <button type="button" onClick={() => window.location.reload()} className="mt-4 text-sm text-emerald-700 underline">
                    আবার চেষ্টা করুন
                </button>
            </div>
        );
    }

    const canManage = !!meta?.canManage;
    const anyModalOpen = !!form || !!completeId || !!cancelTarget || templateOpen || !!seriesDelete;

    return (
        <div className="mx-auto max-w-7xl space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold sm:text-3xl">📋 নোটিশ বোর্ড</h1>
                    <p className="mt-1 text-sm text-slate-500">আবেদন, পরীক্ষা, ভাইভা, মিটিং, ফলাফল, ছুটি — সব প্রোগ্রাম এক জায়গায়</p>
                </div>
                <div className="flex items-center gap-2">
                    {canManage && (
                        <button
                            type="button"
                            onClick={() => setForm({ eventId: null })}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
                        >
                            <Plus className="h-4 w-4" /> নতুন প্রোগ্রাম
                        </button>
                    )}
                    {canManage ? (
                        <HeaderMenu
                            onTemplate={() => setTemplateOpen(true)}
                            onPrint={doPrint}
                        />
                    ) : (
                        meta && (
                            <button
                                type="button"
                                onClick={() => doPrint("week")}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                                title="প্রিন্ট / PDF"
                            >
                                <Printer className="h-4 w-4" /> <span className="hidden sm:inline">প্রিন্ট</span>
                            </button>
                        )
                    )}
                </div>
            </div>

            <SummaryCards counts={counts} loading={!meta || summaryLoading} active={activeSummary} onPick={pickSummary} />

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="min-w-0 space-y-5">
                    {meta ? (
                        <BoardFilters meta={meta} value={filters} onChange={setFilters} />
                    ) : (
                        <div className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white" />
                    )}

                    {!meta || loading ? (
                        <TimelineSkeleton />
                    ) : listError ? (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
                            {listError}
                            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="ml-2 underline">আবার চেষ্টা করুন</button>
                        </div>
                    ) : events.length === 0 ? (
                        <EmptyState
                            scope={filters.scope}
                            filtered={Boolean(filters.categoryId || filters.batchId || filters.q || filters.mine || filters.from)}
                            canManage={canManage}
                            onCreate={() => setForm({ eventId: null })}
                        />
                    ) : (
                        <EventTimeline events={events} now={now} scope={filters.scope} canManage={canManage} actions={actions} />
                    )}
                </div>

                <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
                    <MyTasks items={tasks} loading={!meta || tasksLoading} onChanged={setTasks} onOpenEvent={openEvent} />
                    {meta && <CategoryLegend meta={meta} />}
                </aside>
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
                            onDone={(count) => {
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

function HeaderMenu({ onTemplate, onPrint }: { onTemplate(): void; onPrint(g: PrintGrouping): void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (ev: MouseEvent) => ref.current && !ref.current.contains(ev.target as Node) && setOpen(false);
        const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", esc);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", esc);
        };
    }, [open]);

    const itemCls = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50";
    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-label="আরও"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            >
                <MoreHorizontal className="h-5 w-5" />
            </button>
            {open && (
                <div role="menu" className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    <button type="button" role="menuitem" className={itemCls} onClick={() => { setOpen(false); onTemplate(); }}>
                        <CalendarRange className="h-4 w-4" /> ব্যাচ টাইমলাইন যোগ করুন
                    </button>
                    <Link href="/dashboard/notice-board/manage" role="menuitem" className={itemCls} onClick={() => setOpen(false)}>
                        <FolderCog className="h-4 w-4" /> ক্যাটাগরি ম্যানেজ
                    </Link>
                    <div className="my-1 border-t border-slate-100" />
                    <button type="button" role="menuitem" className={itemCls} onClick={() => { setOpen(false); onPrint("week"); }}>
                        <Printer className="h-4 w-4" /> প্রিন্ট / PDF (সপ্তাহ অনুযায়ী)
                    </button>
                    <button type="button" role="menuitem" className={itemCls} onClick={() => { setOpen(false); onPrint("month"); }}>
                        <Printer className="h-4 w-4" /> প্রিন্ট / PDF (মাস অনুযায়ী)
                    </button>
                </div>
            )}
        </div>
    );
}

function EmptyState({ scope, filtered, canManage, onCreate }: { scope: NoticeScope; filtered: boolean; canManage: boolean; onCreate(): void }) {
    const msg = filtered
        ? "এই ফিল্টারে কোনো প্রোগ্রাম পাওয়া যায়নি।"
        : scope === "upcoming"
            ? "সামনে কোনো প্রোগ্রাম নির্ধারিত নেই।"
            : scope === "ongoing"
                ? "এই মুহূর্তে কোনো প্রোগ্রাম চলমান নেই।"
                : scope === "finished"
                    ? "শেষ হওয়া কোনো প্রোগ্রাম নেই।"
                    : "এখনো কোনো প্রোগ্রাম যোগ করা হয়নি।";
    return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <p className="text-4xl">🗓️</p>
            <p className="mt-3 text-slate-600">{msg}</p>
            {canManage && !filtered && (
                <button
                    type="button"
                    onClick={onCreate}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                    <Plus className="h-4 w-4" /> নতুন প্রোগ্রাম যোগ করুন
                </button>
            )}
        </div>
    );
}

function CategoryLegend({ meta }: { meta: NoticeBoardMeta }) {
    const cats = meta.categories.filter((c) => !c.archived);
    if (!cats.length) return null;
    return (
        <section className="hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:block">
            <h2 className="no-gradient mb-2 text-sm font-semibold text-slate-800">ক্যাটাগরি</h2>
            <ul className="space-y-1.5">
                {cats.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 text-sm text-slate-700">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />
                        <span aria-hidden>{c.icon}</span> {c.name}
                        {c.isMeeting && <span className="ml-auto text-[10px] text-slate-400">মিটিং</span>}
                    </li>
                ))}
            </ul>
        </section>
    );
}
