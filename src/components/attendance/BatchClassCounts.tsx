"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { BatchClassCounts as Counts } from "@/lib/classCounts";
import { getBatchClassCounts } from "@/services/scheduleService";

/** Classes taken per running batch, counted from Teacher Attendance. */
export default function BatchClassCounts() {
    const [counts, setCounts] = useState<Counts[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState<string | null>(null);

    const load = useCallback(() => {
        getBatchClassCounts()
            .then((c) => {
                setCounts(c);
                setFailed(false);
            })
            .catch((e) => {
                console.error("Could not load class counts:", e);
                setFailed(true);
            });
    }, []);

    // Again on coming back to the tab, so a class just saved elsewhere shows up.
    useEffect(() => {
        load();
        window.addEventListener("focus", load);
        return () => window.removeEventListener("focus", load);
    }, [load]);

    return (
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <div className="mb-4">
                <h2 className="text-xl font-semibold text-[#1f2937]">Batch-wise Class Count</h2>
                <p className="text-sm text-[#6b7280] mt-1">
                    Teacher Attendance থেকে স্বয়ংক্রিয়ভাবে হিসাব হয়। কোনো টপিকে ক্লিক করলে কী কী পড়ানো হয়েছে দেখা যাবে।
                </p>
            </div>

            {!counts ? (
                <div className="text-sm text-gray-500 py-4 text-center">
                    {failed ? (
                        <>
                            ক্লাসের সংখ্যা লোড করা যায়নি।{" "}
                            <button type="button" onClick={load} className="font-semibold text-[#059669] underline">
                                আবার চেষ্টা করুন
                            </button>
                        </>
                    ) : (
                        "Loading class count..."
                    )}
                </div>
            ) : counts.length === 0 ? (
                <div className="text-sm text-gray-500 py-4 text-center">কোনো চলমান ব্যাচ নেই।</div>
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
                    {counts.map((batch) => (
                        <div key={batch.batchName} className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                            <div className="bg-[#1e3a5f] px-4 py-3 text-white font-semibold flex items-center justify-between">
                                <span>{batch.batchName}</span>
                                <span className="text-xs font-medium bg-white/15 rounded-full px-2.5 py-1">মোট {batch.totalClasses}টি ক্লাস</span>
                            </div>
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                                    <tr>
                                        <th className="px-4 py-2.5 text-left font-semibold w-12">#</th>
                                        <th className="px-4 py-2.5 text-left font-semibold">Topic</th>
                                        <th className="px-4 py-2.5 text-right font-semibold w-32">Classes Taken</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {batch.subjects.length === 0 && (
                                        <tr>
                                            <td colSpan={3} className="px-4 py-6 text-center text-gray-500 italic">
                                                এই ব্যাচে এখনো কোনো ক্লাস দেওয়া হয়নি।
                                            </td>
                                        </tr>
                                    )}
                                    {batch.subjects.map((s, i) => {
                                        const key = `${batch.batchName}::${s.subjectName}`;
                                        const isOpen = open === key;
                                        return (
                                            <Fragment key={key}>
                                                <tr className="hover:bg-gray-50/50 transition-colors">
                                                    <td className="px-4 py-3 text-gray-500">{i + 1}</td>
                                                    <td className="px-4 py-2.5">
                                                        <button
                                                            type="button"
                                                            aria-expanded={isOpen}
                                                            onClick={() => setOpen(isOpen ? null : key)}
                                                            className="inline-flex items-center gap-1.5 text-left font-medium text-gray-700 hover:text-[#059669] cursor-pointer"
                                                        >
                                                            {s.subjectName}
                                                            <ChevronDown className={`w-4 h-4 shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                                        </button>
                                                    </td>
                                                    <td className="px-4 py-2.5 text-right font-semibold text-gray-900">{s.classCount}</td>
                                                </tr>
                                                {isOpen && (
                                                    <tr className="bg-gray-50/70">
                                                        <td />
                                                        <td colSpan={2} className="px-4 py-3">
                                                            <ol className="space-y-1.5 text-gray-600 list-decimal pl-5">
                                                                {s.topics.map((t) => (
                                                                    <li key={t.topic} className="break-words">
                                                                        {t.topic}
                                                                        {t.classCount > 1 && <span className="text-gray-400"> ({t.classCount}টি ক্লাস)</span>}
                                                                    </li>
                                                                ))}
                                                            </ol>
                                                        </td>
                                                    </tr>
                                                )}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
