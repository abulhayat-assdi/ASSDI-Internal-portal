"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { exportSheetsToXlsx, type ExportRow } from "@/lib/exportRows";
import {
    ATTENDANCE_LABELS,
    ATTENDANCE_STATUSES,
    LOW_ATTENDANCE_THRESHOLD,
    SESSION_KIND_LABELS,
    today as todayStr,
    type AttendanceTally,
} from "@/lib/attendance";
import { formatMinutes, type TopicRow } from "@/lib/attendanceReport";
import type { AttendanceSessionKind, AttendanceStatus } from "@prisma/client";

interface Batch {
    id: string;
    name: string;
    status?: "active" | "archived";
}

interface Summary {
    studentId: string;
    roll: string;
    name: string;
    batchName: string;
    tally: AttendanceTally;
    byKind: Record<AttendanceSessionKind, AttendanceTally>;
    field: { trips: number; minutes: number };
    low: boolean;
}

interface Totals {
    sessions: number;
    classSessions: number;
    practiceSessions: number;
    days: number;
    students: number;
    lowCount: number;
    courseAverage: number | null;
    fieldTrips: number;
    fieldMinutes: number;
}

interface SessionRow {
    id: string;
    date: string;
    time: string;
    batchName: string;
    kind: AttendanceSessionKind;
    subject: string;
    takenByName: string;
    note: string;
    counts: Record<AttendanceStatus, number>;
}

function pct(p: number | null) {
    return p === null ? "—" : `${p}%`;
}

/** First day of the current month — a sensible default window. */
function monthStart(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export default function AttendanceReportPage() {
    const [batches, setBatches] = useState<Batch[]>([]);
    const [batchName, setBatchName] = useState("ALL");
    const [from, setFrom] = useState(monthStart());
    const [to, setTo] = useState(todayStr());
    const [threshold, setThreshold] = useState(LOW_ATTENDANCE_THRESHOLD);
    const [onlyLow, setOnlyLow] = useState(false);
    // Completed batches keep their attendance; they just stay out of the way
    // until asked for.
    const [showCompleted, setShowCompleted] = useState(false);

    const [summaries, setSummaries] = useState<Summary[]>([]);
    const [totals, setTotals] = useState<Totals | null>(null);
    const [topics, setTopics] = useState<TopicRow[]>([]);
    const [leavePortal, setLeavePortal] = useState(false);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);

    useEffect(() => {
        fetch("/api/schedule/batches")
            .then((r) => r.json())
            .then((d) => Array.isArray(d) && setBatches(d))
            .catch(() => undefined);
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams({ from, to, threshold: String(threshold) });
            if (batchName !== "ALL") params.set("batchName", batchName);
            if (showCompleted) params.set("includeArchived", "1");
            const res = await fetch(`/api/attendance/summary?${params}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "রিপোর্ট লোড করা যায়নি।");
            setSummaries(data.summaries);
            setTotals(data.totals);
            setTopics(Array.isArray(data.topics) ? data.topics : []);
            setLeavePortal(Boolean(data.leavePortal));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "রিপোর্ট লোড করা যায়নি।");
        } finally {
            setLoading(false);
        }
    }, [batchName, from, to, threshold, showCompleted]);

    useEffect(() => {
        load();
    }, [load]);

    const rows = onlyLow ? summaries.filter((s) => s.low) : summaries;
    const visibleBatches = showCompleted ? batches : batches.filter((b) => b.status !== "archived");

    const toggleCompleted = (checked: boolean) => {
        setShowCompleted(checked);
        // Don't leave a completed batch selected once they are hidden again.
        if (!checked && batches.some((b) => b.name === batchName && b.status === "archived")) {
            setBatchName("ALL");
        }
    };

    const showField = leavePortal || summaries.some((x) => x.tally.field > 0 || x.field.trips > 0);
    const hasPractice = (totals?.practiceSessions ?? 0) > 0;
    const detailHref = (id: string) => `/dashboard/admin/attendance-report/student/${id}?from=${from}&to=${to}`;

    const exportXlsx = async () => {
        if (!rows.length) {
            toast.error("এক্সপোর্ট করার মতো কিছু নেই।");
            return;
        }
        setExporting(true);
        try {
            // The per-session sheets need every record, so they are fetched only for the export.
            const params = new URLSearchParams({ from, to, threshold: String(threshold), detail: "1" });
            if (batchName !== "ALL") params.set("batchName", batchName);
            if (showCompleted) params.set("includeArchived", "1");
            const res = await fetch(`/api/attendance/summary?${params}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "এক্সপোর্ট করা যায়নি।");
            const sessions: SessionRow[] = data.sessions ?? [];
            const records: { sessionId: string; studentId: string; status: AttendanceStatus; note: string }[] =
                data.records ?? [];

            const studentRows: ExportRow[] = rows.map((s) => ({
                Batch: s.batchName,
                Roll: s.roll,
                Name: s.name,
                Present: s.tally.present,
                Late: s.tally.late,
                Absent: s.tally.absent,
                "On Leave": s.tally.excused,
                Field: s.tally.field,
                "Counted Sessions": s.tally.counted,
                "Attended Sessions": s.tally.attended,
                "Attendance %": s.tally.percentage ?? "",
                "Class %": s.byKind.CLASS.percentage ?? "",
                "Class Sessions": s.byKind.CLASS.counted,
                "Practice %": s.byKind.PRACTICE.percentage ?? "",
                "Practice Sessions": s.byKind.PRACTICE.counted,
                "Field Trips": s.field.trips,
                "Field Minutes": s.field.minutes,
                "Below Threshold": s.low ? "YES" : "",
            }));
            const sessionRows: ExportRow[] = sessions.map((x) => ({
                Date: x.date,
                Time: x.time,
                Batch: x.batchName,
                Kind: SESSION_KIND_LABELS[x.kind],
                Topic: x.subject,
                "Taken By": x.takenByName,
                Present: x.counts.PRESENT,
                Late: x.counts.LATE,
                Absent: x.counts.ABSENT,
                "On Leave": x.counts.EXCUSED,
                Field: x.counts.FIELD,
                Note: x.note,
            }));
            const studentById = new Map(summaries.map((x) => [x.studentId, x]));
            const shown = new Set(rows.map((x) => x.studentId));
            const sessionById = new Map(sessions.map((x) => [x.id, x]));
            const detailRows: ExportRow[] = records
                .filter((r) => shown.has(r.studentId) && sessionById.has(r.sessionId))
                .map((r) => ({ r, x: sessionById.get(r.sessionId)!, st: studentById.get(r.studentId)! }))
                .sort(
                    (a, b) =>
                        a.x.date.localeCompare(b.x.date) ||
                        a.x.time.localeCompare(b.x.time) ||
                        a.st.batchName.localeCompare(b.st.batchName, undefined, { numeric: true }) ||
                        a.st.roll.localeCompare(b.st.roll, undefined, { numeric: true })
                )
                .map(({ r, x, st }) => ({
                    Date: x.date,
                    Time: x.time,
                    Batch: st.batchName,
                    Kind: SESSION_KIND_LABELS[x.kind],
                    Topic: x.subject,
                    Roll: st.roll,
                    Name: st.name,
                    Status: ATTENDANCE_LABELS[r.status],
                    Note: r.note,
                }));
            const topicRows: ExportRow[] = topics.map((t) => ({
                Kind: SESSION_KIND_LABELS[t.kind],
                Topic: t.topic,
                Sessions: t.sessions,
                Present: t.tally.present,
                Late: t.tally.late,
                Absent: t.tally.absent,
                "On Leave": t.tally.excused,
                Field: t.tally.field,
                "Attendance %": t.tally.percentage ?? "",
            }));
            await exportSheetsToXlsx({
                fileName: `attendance-${batchName === "ALL" ? "all-batches" : batchName}-${from}_${to}`,
                sheets: [
                    { name: "Students", rows: studentRows },
                    { name: "Sessions", rows: sessionRows },
                    { name: "Session Detail", rows: detailRows },
                    { name: "Topics", rows: topicRows },
                ],
            });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "এক্সপোর্ট করা যায়নি।");
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800">অ্যাটেনডেন্স রিপোর্ট</h1>
                    <p className="text-slate-500 text-sm mt-1">
                        রানিং ব্যাচের উপস্থিতির হার, প্রতিটি সেশন (Class / Practice) ধরে। Late ও Field উপস্থিত হিসেবে গোনা হয়; On Leave হিসাবের বাইরে।
                        কোনো ছাত্রের নামে ক্লিক করলে তার পূর্ণ বিবরণ দেখা যাবে।
                    </p>
                </div>
                <button
                    onClick={exportXlsx}
                    disabled={exporting}
                    className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-60"
                >
                    {exporting ? "তৈরি হচ্ছে..." : "Excel ডাউনলোড"}
                </button>
            </div>

            {/* Filters */}
            <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                    <label className="block text-xs text-slate-500 mb-1">ব্যাচ</label>
                    <select
                        value={batchName}
                        onChange={(e) => setBatchName(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    >
                        <option value="ALL">সব ব্যাচ</option>
                        {visibleBatches.map((b) => (
                            <option key={b.id} value={b.name}>
                                {b.name}
                                {b.status === "archived" ? " (Completed)" : ""}
                            </option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">শুরু</label>
                    <input
                        type="date"
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">শেষ</label>
                    <input
                        type="date"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">থ্রেশহোল্ড (%)</label>
                    <input
                        type="number"
                        min={1}
                        max={100}
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value) || LOW_ATTENDANCE_THRESHOLD)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                </div>
            </div>

            {/* Totals */}
            {totals && (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                    <Stat
                        label="মোট সেশন"
                        value={totals.sessions}
                        hint={`Class ${totals.classSessions} · Practice ${totals.practiceSessions} · ${totals.days} দিন`}
                    />
                    <Stat label="ছাত্র" value={totals.students} />
                    <Stat
                        label="গড় উপস্থিতি"
                        value={totals.courseAverage === null ? "—" : `${totals.courseAverage}%`}
                    />
                    <Stat
                        label={`${threshold}%-এর নিচে`}
                        value={totals.lowCount}
                        tone={totals.lowCount > 0 ? "warn" : "normal"}
                    />
                    {showField && (
                        <Stat
                            label="Field Practical"
                            value={`${totals.fieldTrips} ট্রিপ`}
                            hint={`বাইরে মোট ${formatMinutes(totals.fieldMinutes)}`}
                        />
                    )}
                </div>
            )}

            <div className="flex flex-wrap gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                        type="checkbox"
                        checked={onlyLow}
                        onChange={(e) => setOnlyLow(e.target.checked)}
                        className="rounded border-slate-300"
                    />
                    শুধু থ্রেশহোল্ডের নিচের ছাত্রদের দেখাও
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                        type="checkbox"
                        checked={showCompleted}
                        onChange={(e) => toggleCompleted(e.target.checked)}
                        className="rounded border-slate-300"
                    />
                    কমপ্লিট হওয়া ব্যাচও দেখাও
                </label>
            </div>

            {/* Table */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-x-auto">
                {loading ? (
                    <div className="p-10 text-center text-slate-400 text-sm">লোড হচ্ছে...</div>
                ) : rows.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">কোনো তথ্য নেই।</div>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                            <tr>
                                <th className="text-left px-4 py-3">ব্যাচ</th>
                                <th className="text-left px-4 py-3">রোল</th>
                                <th className="text-left px-4 py-3">নাম</th>
                                <th className="text-right px-4 py-3">Present</th>
                                <th className="text-right px-4 py-3">Late</th>
                                <th className="text-right px-4 py-3">Absent</th>
                                <th className="text-right px-4 py-3">On Leave</th>
                                {showField && <th className="text-right px-4 py-3">Field</th>}
                                <th className="text-right px-4 py-3">সেশন</th>
                                <th className="text-right px-4 py-3">Class</th>
                                {hasPractice && <th className="text-right px-4 py-3">Practice</th>}
                                {showField && <th className="text-right px-4 py-3">ট্রিপ / সময়</th>}
                                <th className="text-right px-4 py-3">হার</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {rows.map((s) => (
                                <tr key={s.studentId} className={s.low ? "bg-red-50/60" : undefined}>
                                    <td className="px-4 py-2.5 text-slate-500">{s.batchName}</td>
                                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{s.roll}</td>
                                    <td className="px-4 py-2.5 font-medium text-slate-700">
                                        <Link href={detailHref(s.studentId)} className="hover:text-emerald-700 hover:underline">
                                            {s.name}
                                        </Link>
                                    </td>
                                    <td className="px-4 py-2.5 text-right">{s.tally.present}</td>
                                    <td className="px-4 py-2.5 text-right">{s.tally.late}</td>
                                    <td className="px-4 py-2.5 text-right">{s.tally.absent}</td>
                                    <td className="px-4 py-2.5 text-right text-slate-400">{s.tally.excused}</td>
                                    {showField && <td className="px-4 py-2.5 text-right text-sky-700">{s.tally.field}</td>}
                                    <td className="px-4 py-2.5 text-right text-slate-500">
                                        {s.tally.attended}/{s.tally.counted}
                                    </td>
                                    <td className="px-4 py-2.5 text-right text-slate-600">{pct(s.byKind.CLASS.percentage)}</td>
                                    {hasPractice && (
                                        <td className="px-4 py-2.5 text-right text-slate-600">{pct(s.byKind.PRACTICE.percentage)}</td>
                                    )}
                                    {showField && (
                                        <td className="px-4 py-2.5 text-right text-slate-500 whitespace-nowrap">
                                            {s.field.trips ? `${s.field.trips} · ${formatMinutes(s.field.minutes)}` : "—"}
                                        </td>
                                    )}
                                    <td
                                        className={`px-4 py-2.5 text-right font-semibold ${
                                            s.low ? "text-red-600" : "text-slate-700"
                                        }`}
                                    >
                                        {s.tally.percentage === null ? "—" : `${s.tally.percentage}%`}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {/* Topic-wise */}
            {!loading && topics.length > 0 && (
                <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-x-auto">
                    <div className="px-4 py-3 border-b border-slate-100">
                        <h2 className="font-semibold text-slate-700 text-sm">বিষয়ভিত্তিক হিসাব</h2>
                        <p className="text-xs text-slate-400 mt-0.5">প্রতিটি বিষয়ে কয়টি সেশন হয়েছে আর সব ছাত্র মিলিয়ে উপস্থিতি।</p>
                    </div>
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                            <tr>
                                <th className="text-left px-4 py-3">ধরন</th>
                                <th className="text-left px-4 py-3">বিষয়</th>
                                <th className="text-right px-4 py-3">সেশন</th>
                                {ATTENDANCE_STATUSES.map((st) => (
                                    <th key={st} className="text-right px-4 py-3">
                                        {ATTENDANCE_LABELS[st]}
                                    </th>
                                ))}
                                <th className="text-right px-4 py-3">হার</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {topics.map((t) => (
                                <tr key={`${t.kind}-${t.topic}`}>
                                    <td className="px-4 py-2.5 text-slate-500">{SESSION_KIND_LABELS[t.kind]}</td>
                                    <td className="px-4 py-2.5 font-medium text-slate-700">{t.topic}</td>
                                    <td className="px-4 py-2.5 text-right">{t.sessions}</td>
                                    <td className="px-4 py-2.5 text-right">{t.tally.present}</td>
                                    <td className="px-4 py-2.5 text-right">{t.tally.absent}</td>
                                    <td className="px-4 py-2.5 text-right">{t.tally.late}</td>
                                    <td className="px-4 py-2.5 text-right text-slate-400">{t.tally.excused}</td>
                                    <td className="px-4 py-2.5 text-right text-sky-700">{t.tally.field}</td>
                                    <td className="px-4 py-2.5 text-right font-semibold text-slate-700">{pct(t.tally.percentage)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

function Stat({
    label,
    value,
    tone = "normal",
    hint,
}: {
    label: string;
    value: string | number;
    tone?: "normal" | "warn";
    hint?: string;
}) {
    return (
        <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <p className="text-xs text-slate-500">{label}</p>
            <p
                className={`text-2xl font-bold mt-1 ${
                    tone === "warn" ? "text-red-600" : "text-slate-800"
                }`}
            >
                {value}
            </p>
            {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
        </div>
    );
}
