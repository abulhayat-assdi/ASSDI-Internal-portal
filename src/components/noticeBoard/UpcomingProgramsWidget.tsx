"use client";

import { ListTodo } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import { cn } from "@/lib/utils";
import { PRIORITY_META, isMultiDay, phaseOf, rangeText, statusChip } from "./board/utils";

const BOARD = "/dashboard/notice-board";
const CHIP = "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset";

/** Staff dashboard card: running multi-day programs, the next few programs, and my open tasks. */
export default function UpcomingProgramsWidget() {
    const [events, setEvents] = useState<NoticeEventDTO[] | null>(null);
    const [taskCount, setTaskCount] = useState(0);
    const [error, setError] = useState("");

    useEffect(() => {
        let alive = true;
        Promise.all([
            noticeBoardApi.listEvents({ scope: "upcoming" }),
            noticeBoardApi.listEvents({ scope: "ongoing" }),
            noticeBoardApi.myTasks().catch(() => ({ items: [] })),
        ])
            .then(([up, on, tasks]) => {
                if (!alive) return;
                const byId = new Map<string, NoticeEventDTO>();
                for (const e of [...on.events, ...up.events]) if (e.status !== "cancelled") byId.set(e.id, e);
                setEvents([...byId.values()].sort((a, b) => a.startAt.localeCompare(b.startAt)));
                setTaskCount(tasks.items.length);
            })
            .catch((e) => alive && setError(e instanceof Error && e.message ? e.message : "Couldn't load the notice board."));
        return () => {
            alive = false;
        };
    }, []);

    const now = new Date();
    const running = (events ?? []).filter((e) => isMultiDay(e) && phaseOf(e, now).phase === "ongoing");
    const runningIds = new Set(running.map((e) => e.id));
    const next = (events ?? []).filter((e) => !runningIds.has(e.id) && phaseOf(e, now).phase !== "finished").slice(0, 5);

    return (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold sm:text-2xl">Notice Board</h2>
                <div className="flex items-center gap-3">
                    {taskCount > 0 && (
                        <Link
                            href={`${BOARD}#my-tasks`}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
                        >
                            <ListTodo className="h-3.5 w-3.5" /> My tasks · {taskCount}
                        </Link>
                    )}
                    <Link href={BOARD} className="text-sm font-medium text-emerald-700 hover:underline">
                        See all →
                    </Link>
                </div>
            </div>

            {error ? (
                <p className="py-6 text-center text-sm text-slate-500">{error}</p>
            ) : events === null ? (
                <div className="space-y-2" aria-busy="true" aria-label="Loading">
                    {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}
                </div>
            ) : running.length === 0 && next.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Nothing scheduled ahead.</p>
            ) : (
                <div className="grid gap-5 md:grid-cols-2">
                    {running.length > 0 && (
                        <div>
                            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Ongoing</p>
                            <ul className="space-y-2">
                                {running.slice(0, 5).map((e) => <Row key={e.id} e={e} now={now} />)}
                            </ul>
                            {running.length > 5 && (
                                <Link href={`${BOARD}?scope=ongoing`} className="mt-1.5 inline-block text-xs font-medium text-emerald-700 hover:underline">
                                    {running.length - 5} more →
                                </Link>
                            )}
                        </div>
                    )}
                    <div className={cn(running.length === 0 && "md:col-span-2")}>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Coming up</p>
                        {next.length === 0 ? (
                            <p className="text-sm text-slate-500">Nothing else scheduled.</p>
                        ) : (
                            <ul className="space-y-2">
                                {next.map((e) => <Row key={e.id} e={e} now={now} />)}
                            </ul>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}

function Row({ e, now }: { e: NoticeEventDTO; now: Date }) {
    const status = statusChip(e, now);
    const prio = PRIORITY_META[e.priority];
    const color = e.category.color || "#64748b";
    return (
        <li>
            <Link
                href={`${BOARD}?event=${e.id}`}
                className="flex items-stretch overflow-hidden rounded-xl border border-slate-200 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
                <span className="w-1 shrink-0" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1 px-3 py-2">
                    <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{e.title}</span>
                        {prio && <span className={cn(CHIP, prio.cls)}>{prio.label}</span>}
                        <span className={cn(CHIP, status.cls)}>{status.label}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                        <span className="truncate">
                            {e.category.name} · {rangeText(e)}
                            {e.batches.length > 0 && ` · ${e.batches.map((b) => b.name).join(", ")}`}
                        </span>
                    </span>
                </span>
            </Link>
        </li>
    );
}
