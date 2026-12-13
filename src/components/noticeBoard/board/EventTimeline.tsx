"use client";

import { Pin } from "lucide-react";
import type { NoticeEventDTO, NoticeScope } from "@/lib/noticeBoard/types";
import { dhakaDateKey } from "@/lib/noticeBoard/time";
import EventCard, { type EventCardActions } from "./EventCard";
import { bn, dayHeader, phaseOf, startKeyOf } from "./utils";

interface Props {
    events: NoticeEventDTO[];
    now: Date;
    scope: NoticeScope;
    canManage: boolean;
    actions: EventCardActions;
}

interface DayGroup {
    key: string;
    ongoing: NoticeEventDTO[];
    items: NoticeEventDTO[];
}

/** Pinned first; then Dhaka-day groups; multi-day programs already running sit under today as "চলমান". */
export function groupTimeline(events: NoticeEventDTO[], now: Date, scope: NoticeScope) {
    const todayKey = dhakaDateKey(now);
    const pinned: NoticeEventDTO[] = [];
    const days = new Map<string, DayGroup>();
    const dayOf = (key: string) => {
        let g = days.get(key);
        if (!g) {
            g = { key, ongoing: [], items: [] };
            days.set(key, g);
        }
        return g;
    };

    for (const e of events) {
        if (e.pinned) {
            pinned.push(e);
            continue;
        }
        const startKey = startKeyOf(e);
        const ph = phaseOf(e, now);
        if (ph.phase === "ongoing" && startKey < todayKey) dayOf(todayKey).ongoing.push(e);
        else dayOf(startKey).items.push(e);
    }

    const byStart = (a: NoticeEventDTO, b: NoticeEventDTO) => a.startAt.localeCompare(b.startAt);
    const groups = [...days.values()];
    for (const g of groups) {
        g.items.sort(byStart);
        // Ending soonest first among the running ones.
        g.ongoing.sort((a, b) => (a.endAt ?? a.startAt).localeCompare(b.endAt ?? b.startAt));
    }
    groups.sort((a, b) => a.key.localeCompare(b.key));
    // Finished/archive reads newest first.
    if (scope === "finished") groups.reverse();
    return { pinned, groups, todayKey };
}

export default function EventTimeline({ events, now, scope, canManage, actions }: Props) {
    const { pinned, groups, todayKey } = groupTimeline(events, now, scope);

    return (
        <div className="space-y-6">
            {pinned.length > 0 && (
                <section>
                    <SectionHeader
                        title={<span className="inline-flex items-center gap-1.5"><Pin className="h-4 w-4 text-amber-500" /> পিন করা</span>}
                        count={pinned.length}
                        tone="amber"
                    />
                    <div className="grid gap-3">
                        {pinned.map((e) => (
                            <EventCard key={e.id} event={e} now={now} canManage={canManage} actions={actions} />
                        ))}
                    </div>
                </section>
            )}

            {groups.map((g) => {
                const h = dayHeader(g.key, todayKey);
                const isToday = g.key === todayKey;
                return (
                    <section key={g.key}>
                        <SectionHeader
                            title={
                                <span>
                                    {h.label}
                                    {h.sub && <span className="ml-2 text-sm font-normal text-slate-500">{h.sub}</span>}
                                </span>
                            }
                            count={g.items.length + g.ongoing.length}
                            tone={isToday ? "emerald" : g.key < todayKey ? "slate" : "blue"}
                        />
                        {g.ongoing.length > 0 && (
                            <div className="mb-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-2.5 sm:p-3">
                                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                                    🟢 চলমান · {bn(g.ongoing.length)}টি
                                </p>
                                <div className="grid gap-2.5">
                                    {g.ongoing.map((e) => (
                                        <EventCard key={e.id} event={e} now={now} canManage={canManage} actions={actions} />
                                    ))}
                                </div>
                            </div>
                        )}
                        {g.items.length > 0 && (
                            <div className="grid gap-3">
                                {g.items.map((e) => (
                                    <EventCard key={e.id} event={e} now={now} canManage={canManage} actions={actions} />
                                ))}
                            </div>
                        )}
                    </section>
                );
            })}
        </div>
    );
}

const TONES = {
    amber: "bg-amber-400",
    emerald: "bg-emerald-500",
    blue: "bg-blue-400",
    slate: "bg-slate-300",
} as const;

function SectionHeader({ title, count, tone }: { title: React.ReactNode; count: number; tone: keyof typeof TONES }) {
    return (
        <div className="sticky top-16 z-[5] -mx-1 mb-2.5 flex items-center gap-2 bg-slate-50/95 px-1 py-1.5 backdrop-blur">
            <span className={`h-2.5 w-2.5 rounded-full ${TONES[tone]}`} aria-hidden />
            <h2 className="no-gradient text-base font-semibold text-slate-800">{title}</h2>
            <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-500 ring-1 ring-slate-200">{bn(count)}</span>
        </div>
    );
}

export function TimelineSkeleton() {
    return (
        <div className="space-y-6" aria-busy="true" aria-label="লোড হচ্ছে">
            {[0, 1].map((s) => (
                <div key={s} className="space-y-3">
                    <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="flex overflow-hidden rounded-xl border border-slate-200 bg-white">
                            <div className="w-1.5 bg-slate-200" />
                            <div className="flex-1 space-y-2 p-4">
                                <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                                <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
                                <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                            </div>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}
