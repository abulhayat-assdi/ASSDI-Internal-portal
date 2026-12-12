"use client";

import { SESSION_KIND_LABELS, dhakaTime } from "@/lib/attendance";
import { KIND_STYLE, STATUS_ORDER, STATUS_SHORT, STATUS_STYLE, type RollCallSession } from "./rollCallTypes";

/** One roll call of the day: kind, topic, time, who took it, and its counts. */
export default function SessionCard({
    session,
    index,
    onOpen,
    onDelete,
}: {
    session: RollCallSession;
    /** 1-based position in the day, shown as "#1", "#2"… */
    index: number;
    onOpen: () => void;
    /** Only passed when the viewer may delete roll calls. */
    onDelete?: () => void;
}) {
    const edited =
        new Date(session.updatedAt).getTime() - new Date(session.takenAt).getTime() > 60 * 1000;
    return (
        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono text-slate-400">#{index}</span>
                        <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${KIND_STYLE[session.kind]}`}
                        >
                            {SESSION_KIND_LABELS[session.kind]}
                        </span>
                        <span className="text-sm font-semibold text-slate-700">
                            {dhakaTime(new Date(session.takenAt))}
                        </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-800 truncate">
                        {session.subject || (
                            <span className="text-slate-400">
                                {session.kind === "PRACTICE" ? "প্র্যাকটিস" : "টপিক নেই"}
                            </span>
                        )}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                        নিয়েছেন: {session.takenByName || "অজানা"}
                        {edited && <span className="text-slate-400"> · সংশোধিত</span>}
                    </p>
                </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
                {STATUS_ORDER.map((s) => (
                    <span
                        key={s}
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[s].pill}`}
                    >
                        {STATUS_SHORT[s]} {session.counts[s]}
                    </span>
                ))}
            </div>

            {session.note && <p className="text-xs text-slate-500 line-clamp-2">নোট: {session.note}</p>}

            <div className="flex gap-2 mt-auto">
                <button
                    onClick={onOpen}
                    className="flex-1 text-xs px-3 py-2 rounded-lg bg-slate-50 text-slate-700 hover:bg-slate-100 font-medium"
                >
                    খুলুন / সংশোধন
                </button>
                {onDelete && (
                    <button
                        onClick={onDelete}
                        className="text-xs px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 font-medium"
                    >
                        মুছুন
                    </button>
                )}
            </div>
        </div>
    );
}
