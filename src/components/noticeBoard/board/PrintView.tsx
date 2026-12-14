"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import {
    PRIORITY_META, addDaysToKey, bn, bnDate, bnDateTime, rangeText, startKeyOf, weekStartKey,
} from "./utils";

export type PrintGrouping = "week" | "month";

const BN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
const keyDate = (key: string) => new Date(`${key}T00:00:00+06:00`);

function groupFor(e: NoticeEventDTO, by: PrintGrouping): { key: string; label: string } {
    const k = startKeyOf(e);
    if (by === "month") {
        const [y, m] = k.split("-").map(Number);
        return { key: k.slice(0, 7), label: `${BN_MONTHS[m - 1]} ${bn(y)}` };
    }
    const ws = weekStartKey(k);
    const we = addDaysToKey(ws, 6);
    return { key: ws, label: `সপ্তাহ: ${bnDate(keyDate(ws))} – ${bnDate(keyDate(we), true)}` };
}

/**
 * Print-only list of the current filtered programs. Rendered into <body> so the
 * print stylesheet can hide the whole dashboard chrome and show just this.
 */
export default function PrintView({
    events,
    grouping,
    filterSummary,
    courseTitle,
}: {
    events: NoticeEventDTO[];
    grouping: PrintGrouping;
    filterSummary: string;
    courseTitle?: string;
}) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    if (!mounted) return null;

    const sorted = [...events].sort((a, b) => a.startAt.localeCompare(b.startAt));
    const groups: { key: string; label: string; items: NoticeEventDTO[] }[] = [];
    for (const e of sorted) {
        const g = groupFor(e, grouping);
        const last = groups[groups.length - 1];
        if (last && last.key === g.key) last.items.push(e);
        else groups.push({ ...g, items: [e] });
    }

    return createPortal(
        <div className="nb-print-root">
            <style>{`
                .nb-print-root { display: none; }
                @media print {
                    @page { size: A4; margin: 12mm; }
                    body > *:not(.nb-print-root) { display: none !important; }
                    .nb-print-root { display: block; color: #0f172a; font-size: 11px; }
                    .nb-print-root table { width: 100%; border-collapse: collapse; }
                    .nb-print-root th, .nb-print-root td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
                    .nb-print-root th { background: #f1f5f9; }
                    .nb-print-root h1, .nb-print-root h2 { background: none !important; color: #0f172a !important; -webkit-text-fill-color: #0f172a; }
                    .nb-print-root .nb-group { break-inside: auto; margin-top: 14px; }
                    .nb-print-root tr { break-inside: avoid; }
                    .nb-print-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                }
            `}</style>
            <h1 className="no-gradient" style={{ fontSize: 18, fontWeight: 700 }}>📋 নোটিশ বোর্ড — প্রোগ্রাম সূচি</h1>
            {courseTitle && <p style={{ marginTop: 2 }}>{courseTitle}</p>}
            <p style={{ marginTop: 2, color: "#475569" }}>
                {filterSummary} · মোট {bn(events.length)}টি · প্রিন্ট: {bnDateTime(new Date().toISOString())}
            </p>
            {groups.length === 0 && <p style={{ marginTop: 16 }}>কোনো প্রোগ্রাম নেই।</p>}
            {groups.map((g) => (
                <div key={g.key} className="nb-group">
                    <h2 className="no-gradient" style={{ fontSize: 13, fontWeight: 700, margin: "0 0 4px" }}>{g.label}</h2>
                    <table>
                        <thead>
                            <tr>
                                <th style={{ width: "24%" }}>সময়</th>
                                <th>প্রোগ্রাম</th>
                                <th style={{ width: "14%" }}>ক্যাটাগরি</th>
                                <th style={{ width: "16%" }}>ব্যাচ</th>
                                <th style={{ width: "16%" }}>স্থান / দায়িত্ব</th>
                            </tr>
                        </thead>
                        <tbody>
                            {g.items.map((e) => {
                                const prio = PRIORITY_META[e.priority];
                                return (
                                    <tr key={e.id}>
                                        <td>{rangeText(e)}</td>
                                        <td>
                                            <span style={{ fontWeight: 600, textDecoration: e.status === "cancelled" ? "line-through" : undefined }}>{e.title}</span>
                                            {prio && <span> [{prio.label}]</span>}
                                            {e.status === "completed" && <span> ✅ সম্পন্ন</span>}
                                            {e.status === "cancelled" && <span> ❌ বাতিল{e.cancelReason ? ` — ${e.cancelReason}` : ""}</span>}
                                        </td>
                                        <td>
                                            <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: e.category.color, marginRight: 4 }} />
                                            {e.category.name}
                                        </td>
                                        <td>{e.batches.map((b) => b.name).join(", ") || "—"}</td>
                                        <td>
                                            {e.location || (e.onlineLink ? "অনলাইন" : "")}
                                            {e.assignees.length > 0 && <div>👤 {e.assignees.map((a) => a.displayName).join(", ")}</div>}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ))}
        </div>,
        document.body,
    );
}
