"use client";

import type { NoticeEventDTO, NoticeScope } from "@/lib/noticeBoard/types";
import { dhakaDateKey } from "@/lib/noticeBoard/time";
import { cn } from "@/lib/utils";
import EventCard, { type EventCardActions } from "./EventCard";
import { dayHeader, phaseOf, startKeyOf } from "./utils";

interface Props {
    events: NoticeEventDTO[];
    now: Date;
    scope: NoticeScope;
    canManage: boolean;
    actions: EventCardActions;
}

interface DayGroup {
    key: string;
    items: NoticeEventDTO[];
}

/**
 * Pinned first; then programs that began on an earlier day and are still running ("Ongoing");
 * then one group per Dhaka day.
 */
export function groupTimeline(events: NoticeEventDTO[], now: Date, scope: NoticeScope) {
    const todayKey = dhakaDateKey(now);
    const pinned: NoticeEventDTO[] = [];
    const ongoing: NoticeEventDTO[] = [];
    const days = new Map<string, DayGroup>();

    for (const e of events) {
        if (e.pinned) {
            pinned.push(e);
            continue;
        }
        const startKey = startKeyOf(e);
        if (scope !== "finished" && e.status === "scheduled" && startKey < todayKey && phaseOf(e, now).phase === "ongoing") {
            ongoing.push(e);
            continue;
        }
        let g = days.get(startKey);
        if (!g) {
            g = { key: startKey, items: [] };
            days.set(startKey, g);
        }
        g.items.push(e);
    }

    const byStart = (a: NoticeEventDTO, b: NoticeEventDTO) => a.startAt.localeCompare(b.startAt);
    const groups = [...days.values()];
    for (const g of groups) g.items.sort(byStart);
    // Ending soonest first among the running ones.
    ongoing.sort((a, b) => (a.endAt ?? a.startAt).localeCompare(b.endAt ?? b.startAt));
    groups.sort((a, b) => a.key.localeCompare(b.key));
    // Past reads newest first.
    if (scope === "finished") groups.reverse();
    return { pinned, ongoing, groups, todayKey };
}

export default function EventTimeline({ events, now, scope, canManage, actions }: Props) {
    const { pinned, ongoing, groups, todayKey } = groupTimeline(events, now, scope);
    const list = (items: NoticeEventDTO[]) => (
        <div className="space-y-2">
            {items.map((e) => (
                <EventCard key={e.id} event={e} now={now} canManage={canManage} actions={actions} />
            ))}
        </div>
    );

    return (
        <div className="space-y-7">
            {pinned.length > 0 && (
                <section aria-label="Pinned">
                    <SectionHeader title="Pinned" count={pinned.length} dot="bg-amber-400" />
                    {list(pinned)}
                </section>
            )}

            {ongoing.length > 0 && (
                <section aria-label="Ongoing">
                    <SectionHeader title="Ongoing" sub="Started earlier, still running" count={ongoing.length} dot="bg-emerald-500" />
                    {list(ongoing)}
                </section>
            )}

            {groups.map((g) => {
                const h = dayHeader(g.key, todayKey);
                const isToday = g.key === todayKey;
                return (
                    <section key={g.key} aria-label={h.label}>
                        <SectionHeader
                            title={h.label}
                            sub={h.sub}
                            count={g.items.length}
                            dot={isToday ? "bg-emerald-500" : g.key < todayKey ? "bg-slate-300" : "bg-blue-400"}
                            strong={isToday}
                        />
                        {list(g.items)}
                    </section>
                );
            })}
        </div>
    );
}

function SectionHeader({ title, sub, count, dot, strong }: { title: string; sub?: string; count: number; dot: string; strong?: boolean }) {
    return (
        <div className="sticky top-16 z-[5] -mx-2 mb-2 flex items-baseline gap-2 bg-slate-50/90 px-2 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-slate-50/75">
            <span className={cn("h-2 w-2 shrink-0 translate-y-[-1px] self-center rounded-full", dot)} aria-hidden />
            <h2 className={cn("no-gradient text-sm font-semibold", strong ? "text-slate-900" : "text-slate-700")}>{title}</h2>
            {sub && <span className="text-sm text-slate-400">{sub}</span>}
            <span className="ml-auto text-xs tabular-nums text-slate-400">{count}</span>
        </div>
    );
}

export function TimelineSkeleton() {
    return (
        <div className="space-y-7" aria-busy="true" aria-label="Loading programs">
            {[0, 1].map((s) => (
                <div key={s} className="space-y-2">
                    <div className="mb-3 h-4 w-32 animate-pulse rounded bg-slate-200" />
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="flex overflow-hidden rounded-xl border border-slate-200 bg-white">
                            <div className="w-1 bg-slate-200" />
                            <div className="flex-1 space-y-2 px-4 py-3">
                                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
                                <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                            </div>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}
