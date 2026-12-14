"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import { bnPhaseLabel } from "@/lib/noticeBoard/time";
import { cn } from "@/lib/utils";
import { PRIORITY_META, bn, isMultiDay, phaseChipClass, phaseOf, rangeText, tint } from "./board/utils";

const BOARD = "/dashboard/notice-board";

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
            .catch((e) => alive && setError(e instanceof Error ? e.message : "লোড করা যায়নি"));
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
                <h2 className="text-xl font-semibold sm:text-2xl">📋 নোটিশ বোর্ড</h2>
                <div className="flex items-center gap-2">
                    {taskCount > 0 && (
                        <Link
                            href={`${BOARD}#my-tasks`}
                            className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-200"
                        >
                            ☑️ আমার কাজ {bn(taskCount)}টি
                        </Link>
                    )}
                    <Link href={BOARD} className="text-sm font-medium text-emerald-700 hover:underline">
                        সব দেখুন →
                    </Link>
                </div>
            </div>

            {error ? (
                <p className="py-6 text-center text-sm text-slate-500">{error}</p>
            ) : events === null ? (
                <div className="space-y-2">
                    {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}
                </div>
            ) : running.length === 0 && next.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">🗓️ সামনে কোনো প্রোগ্রাম নির্ধারিত নেই</p>
            ) : (
                <div className="grid gap-4 md:grid-cols-2">
                    {running.length > 0 && (
                        <div>
                            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">🟢 চলমান আবেদন / প্রোগ্রাম</p>
                            <ul className="space-y-2">
                                {running.slice(0, 5).map((e) => <Row key={e.id} e={e} now={now} />)}
                            </ul>
                            {running.length > 5 && (
                                <Link href={`${BOARD}?scope=ongoing`} className="mt-1 inline-block text-xs text-emerald-700 hover:underline">
                                    আরও {bn(running.length - 5)}টি →
                                </Link>
                            )}
                        </div>
                    )}
                    <div className={cn(running.length === 0 && "md:col-span-2")}>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-blue-700">⏭️ আসন্ন</p>
                        {next.length === 0 ? (
                            <p className="text-sm text-slate-500">আর কোনো প্রোগ্রাম নেই</p>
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
    const phase = phaseOf(e, now);
    const prio = PRIORITY_META[e.priority];
    const color = e.category.color || "#64748b";
    return (
        <li>
            <Link
                href={`${BOARD}?event=${e.id}`}
                className="flex items-stretch overflow-hidden rounded-xl border border-slate-200 hover:bg-slate-50"
            >
                <span className="w-1.5 shrink-0" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1 px-3 py-2">
                    <span className="flex items-center gap-1.5 text-[11px]">
                        <span className="rounded-full px-1.5 py-0.5 font-medium" style={{ backgroundColor: tint(color, 14), color }}>
                            {e.category.icon} {e.category.name}
                        </span>
                        {prio && <span className={cn("rounded-full border px-1.5 py-0.5 font-semibold", prio.cls)}>{prio.label}</span>}
                        <span className={cn("ml-auto shrink-0 rounded-full border px-1.5 py-0.5 font-medium", phaseChipClass(phase))}>{bnPhaseLabel(phase)}</span>
                    </span>
                    <span className="mt-1 block truncate text-sm font-semibold text-slate-900">{e.title}</span>
                    <span className="block truncate text-xs text-slate-500">
                        🗓️ {rangeText(e)}
                        {e.batches.length > 0 && ` · 🎓 ${e.batches.map((b) => b.name).join(", ")}`}
                    </span>
                </span>
            </Link>
        </li>
    );
}
