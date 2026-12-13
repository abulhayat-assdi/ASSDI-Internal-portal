"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import {
    ATTENDANCE_LABELS,
    CORRECTION_STATUS_LABELS,
    SESSION_KIND_LABELS,
    effectiveCorrectionStatus,
    type AttendanceTally,
} from "@/lib/attendance";
import { formatMinutes, sessionLabel, type TopicRow } from "@/lib/attendanceReport";
import { exportSheetsToXlsx } from "@/lib/exportRows";
import type { AttendanceCorrectionStatus, AttendanceSessionKind, AttendanceStatus } from "@prisma/client";
import type { DailyAttendancePoint } from "@/components/attendance/StudentAttendanceChart";

const StudentAttendanceChart = dynamic(() => import("@/components/attendance/StudentAttendanceChart"), {
    ssr: false,
    loading: () => <div className="h-56 animate-pulse bg-slate-50 rounded-lg" />,
});

interface SessionItem {
    id: string;
    date: string;
    time: string;
    kind: AttendanceSessionKind;
    subject: string;
    takenByName: string;
    sessionNote: string;
    status: AttendanceStatus | null;
    note: string;
}

interface LeaveItem {
    id: string;
    source: "portal" | "local";
    status: string;
    reason: string;
    official: boolean;
    start: string;
    end: string;
    lateMinutes: number | null;
}

interface TripItem {
    exitTime: string;
    entryTime: string | null;
    entryDate: string | null;
    minutes: number;
    official: boolean;
    reason: string;
}

interface Day {
    date: string;
    sessions: SessionItem[];
    attended: number;
    counted: number;
    leaves: LeaveItem[];
    trips: TripItem[];
}

interface Correction {
    id: string;
    date: string;
    kind: AttendanceSessionKind | null;
    subject: string | null;
    time: string | null;
    currentStatus: AttendanceStatus;
    requestedStatus: AttendanceStatus;
    approvedStatus: AttendanceStatus | null;
    reason: string;
    status: AttendanceCorrectionStatus;
    reviewedByName: string | null;
    reviewNote: string | null;
    createdAt: string;
}

interface EmailItem {
    id: string;
    kind: string;
    subject: string;
    status: string;
    recipients: string[];
    createdAt: string;
}

interface Detail {
    student: {
        id: string;
        name: string;
        roll: string;
        batchName: string;
        batchStatus: string;
        courseStatus: string;
        phone: string;
        email: string | null;
        photo: string | null;
        guardianName: string | null;
        guardianPhone: string | null;
        guardianEmail: string | null;
    };
    range: { from: string; to: string; batchStart: string };
    leavePortal: boolean;
    tally: AttendanceTally;
    byKind: Record<AttendanceSessionKind, AttendanceTally>;
    topics: TopicRow[];
    sessionsHeld: number;
    notRecorded: number;
    field: { trips: number; minutes: number };
    streaks: {
        current: { type: "LATE" | "ABSENT"; count: number; from: string; to: string } | null;
        longest: { LATE: number; ABSENT: number };
    };
    timeline: Day[];
    chart: DailyAttendancePoint[];
    leaves: LeaveItem[];
    corrections: Correction[];
    emails: EmailItem[];
}

const STATUS_BADGE: Record<AttendanceStatus, string> = {
    PRESENT: "bg-emerald-50 text-emerald-700",
    ABSENT: "bg-red-50 text-red-700",
    LATE: "bg-amber-50 text-amber-700",
    EXCUSED: "bg-slate-100 text-slate-600",
    FIELD: "bg-sky-50 text-sky-700",
};

const KIND_BADGE: Record<AttendanceSessionKind, string> = {
    CLASS: "bg-indigo-50 text-indigo-700",
    PRACTICE: "bg-violet-50 text-violet-700",
};

const REQUEST_BADGE: Record<AttendanceCorrectionStatus, string> = {
    PENDING: "bg-blue-50 text-blue-700",
    APPROVED: "bg-emerald-50 text-emerald-700",
    REJECTED: "bg-red-50 text-red-700",
};

const EMAIL_KIND_LABELS: Record<string, string> = {
    streak_late: "পরপর লেট",
    streak_absent: "পরপর অনুপস্থিত",
    streak_escalation: "স্টাফকে এসকেলেশন",
    streak_guardian: "অভিভাবককে",
    leave_new: "নতুন ছুটির আবেদন",
    leave_confirm: "ছুটির রিসিপ্ট",
    correction_new: "সংশোধনের আবেদন",
};

function pct(p: number | null) {
    return p === null ? "—" : `${p}%`;
}

function when(iso: string) {
    return new Date(iso).toLocaleString("en-GB", {
        timeZone: "Asia/Dhaka",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export default function StudentAttendanceDetailPage() {
    return (
        <Suspense fallback={<div className="p-6 text-slate-400 text-sm">লোড হচ্ছে...</div>}>
            <DetailView />
        </Suspense>
    );
}

function DetailView() {
    const params = useParams<{ batchStudentId: string }>();
    const search = useSearchParams();
    const id = params.batchStudentId;

    const [from, setFrom] = useState(search.get("from") ?? "");
    const [to, setTo] = useState(search.get("to") ?? "");
    const [data, setData] = useState<Detail | null>(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(
        async (f: string, t: string) => {
            setLoading(true);
            try {
                const qs = new URLSearchParams({ id });
                if (f) qs.set("from", f);
                if (t) qs.set("to", t);
                const res = await fetch(`/api/attendance/student-detail?${qs}`);
                const body = await res.json();
                if (!res.ok) throw new Error(body.error || "লোড করা যায়নি।");
                setData(body);
                setFrom(body.range.from);
                setTo(body.range.to);
            } catch (e) {
                toast.error(e instanceof Error ? e.message : "লোড করা যায়নি।");
            } finally {
                setLoading(false);
            }
        },
        [id]
    );

    useEffect(() => {
        load(search.get("from") ?? "", search.get("to") ?? "");
        // Only on first open; later reloads come from the filter buttons.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]);

    if (loading && !data) return <div className="p-6 text-slate-400 text-sm">লোড হচ্ছে...</div>;
    if (!data) return <div className="p-6 text-slate-400 text-sm">তথ্য পাওয়া যায়নি।</div>;

    const { student, tally, byKind, field, streaks } = data;
    const showField = data.leavePortal || field.trips > 0 || tally.field > 0;

    const exportXlsx = async () => {
        const sessions = data.timeline
            .flatMap((d) => d.sessions)
            .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
        const trips = [...data.timeline]
            .reverse()
            .flatMap((d) => d.trips.map((t) => ({ date: d.date, ...t })));
        await exportSheetsToXlsx({
            fileName: `attendance-${student.batchName}-${student.roll}-${data.range.from}_${data.range.to}`,
            sheets: [
                {
                    name: "Summary",
                    rows: [
                        { Field: "Name", Value: student.name },
                        { Field: "Batch", Value: student.batchName },
                        { Field: "Roll", Value: student.roll },
                        { Field: "From", Value: data.range.from },
                        { Field: "To", Value: data.range.to },
                        { Field: "Sessions held", Value: data.sessionsHeld },
                        { Field: "Not recorded", Value: data.notRecorded },
                        { Field: "Counted sessions", Value: tally.counted },
                        { Field: "Attended sessions", Value: tally.attended },
                        { Field: "Attendance %", Value: tally.percentage ?? "" },
                        { Field: "Present", Value: tally.present },
                        { Field: "Late", Value: tally.late },
                        { Field: "Absent", Value: tally.absent },
                        { Field: "On Leave", Value: tally.excused },
                        { Field: "Field", Value: tally.field },
                        { Field: "Class %", Value: byKind.CLASS.percentage ?? "" },
                        { Field: "Practice %", Value: byKind.PRACTICE.percentage ?? "" },
                        { Field: "Field trips", Value: field.trips },
                        { Field: "Field minutes", Value: field.minutes },
                        { Field: "Longest late streak (sessions)", Value: streaks.longest.LATE },
                        { Field: "Longest absent streak (sessions)", Value: streaks.longest.ABSENT },
                    ],
                },
                {
                    name: "Sessions",
                    rows: sessions.map((s) => ({
                        Date: s.date,
                        Time: s.time,
                        Kind: SESSION_KIND_LABELS[s.kind],
                        Topic: s.subject,
                        Status: s.status ? ATTENDANCE_LABELS[s.status] : "Not recorded",
                        Note: s.note,
                        "Taken By": s.takenByName,
                        "Session Note": s.sessionNote,
                    })),
                },
                {
                    name: "Topics",
                    rows: data.topics.map((t) => ({
                        Kind: SESSION_KIND_LABELS[t.kind],
                        Topic: t.topic,
                        Sessions: t.sessions,
                        Present: t.tally.present,
                        Late: t.tally.late,
                        Absent: t.tally.absent,
                        "On Leave": t.tally.excused,
                        Field: t.tally.field,
                        "Attendance %": t.tally.percentage ?? "",
                    })),
                },
                {
                    name: "Gate Movements",
                    rows: trips.map((t) => ({
                        Date: t.date,
                        Exit: t.exitTime,
                        Entry: t.entryTime ? `${t.entryDate ? `${t.entryDate} ` : ""}${t.entryTime}` : "still outside",
                        Minutes: t.minutes,
                        Type: t.official ? "Field (Official)" : "Personal leave",
                        Reason: t.reason,
                    })),
                },
                {
                    name: "Leaves",
                    rows: data.leaves.map((l) => ({
                        Start: l.start,
                        End: l.end,
                        Status: l.status,
                        Type: l.official ? "Official / Field" : "Personal",
                        Reason: l.reason,
                        "Late Return (min)": l.lateMinutes ?? "",
                        Source: l.source === "portal" ? "Leave Portal" : "Portal (old)",
                    })),
                },
                {
                    name: "Corrections",
                    rows: data.corrections.map((c) => ({
                        Date: c.date,
                        Session: c.kind ? sessionLabel({ kind: c.kind, subject: c.subject, time: c.time }) : "",
                        From: ATTENDANCE_LABELS[c.currentStatus],
                        Requested: ATTENDANCE_LABELS[c.requestedStatus],
                        Outcome: CORRECTION_STATUS_LABELS[c.status],
                        "Applied As": (() => {
                            const a = effectiveCorrectionStatus(c);
                            return a ? ATTENDANCE_LABELS[a] : "";
                        })(),
                        Reason: c.reason,
                        Reviewer: c.reviewedByName ?? "",
                        "Review Note": c.reviewNote ?? "",
                        Submitted: when(c.createdAt),
                    })),
                },
                {
                    name: "Emails",
                    rows: data.emails.map((e) => ({
                        Sent: when(e.createdAt),
                        Kind: EMAIL_KIND_LABELS[e.kind] ?? e.kind,
                        Subject: e.subject,
                        Status: e.status,
                        To: e.recipients.join(", "),
                    })),
                },
            ],
        });
    };

    return (
        <div className="space-y-6 print:space-y-4 print:text-[12px]">
            <style>{`@media print { aside, nav, header, .no-print { display: none !important; } main { padding: 0 !important; } .print-break { break-inside: avoid; } }`}</style>

            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <Link href="/dashboard/admin/attendance-report" className="text-sm text-emerald-700 hover:underline">
                    ← অ্যাটেনডেন্স রিপোর্ট
                </Link>
                <div className="flex gap-2">
                    <button
                        onClick={() => window.print()}
                        className="bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
                    >
                        প্রিন্ট
                    </button>
                    <button
                        onClick={exportXlsx}
                        className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700"
                    >
                        Excel ডাউনলোড
                    </button>
                </div>
            </div>

            {/* Identity */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-wrap items-center gap-5 print-break">
                {student.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={student.photo}
                        alt={student.name}
                        className="w-20 h-20 rounded-xl object-cover border border-slate-200"
                    />
                ) : (
                    <div className="w-20 h-20 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center text-2xl font-bold">
                        {student.name.slice(0, 1)}
                    </div>
                )}
                <div className="flex-1 min-w-[12rem]">
                    <h1 className="text-2xl font-bold text-slate-800">{student.name}</h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                        {student.batchName} · রোল <span className="font-mono">{student.roll}</span> · {student.courseStatus}
                        {student.batchStatus === "archived" ? " · ব্যাচ কমপ্লিট" : ""}
                    </p>
                    <p className="text-sm text-slate-500 mt-0.5">
                        {student.phone || "—"}
                        {student.email ? ` · ${student.email}` : ""}
                    </p>
                </div>
                <div className="text-sm text-slate-600 min-w-[12rem]">
                    <p className="text-xs text-slate-400">অভিভাবক</p>
                    <p className="font-medium">{student.guardianName || "—"}</p>
                    <p className="text-slate-500">
                        {student.guardianPhone || "—"}
                        {student.guardianEmail ? ` · ${student.guardianEmail}` : ""}
                    </p>
                </div>
            </div>

            {/* Range */}
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-end gap-3 no-print">
                <div>
                    <label className="block text-xs text-slate-500 mb-1">শুরু</label>
                    <input
                        type="date"
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                        className="border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">শেষ</label>
                    <input
                        type="date"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                        className="border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                </div>
                <button
                    onClick={() => load(from, to)}
                    disabled={loading}
                    className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-60"
                >
                    দেখাও
                </button>
                <button
                    onClick={() => load(data.range.batchStart, "")}
                    disabled={loading}
                    className="border border-slate-200 text-slate-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
                >
                    পুরো ব্যাচের সময়
                </button>
            </div>
            <p className="hidden print:block text-sm text-slate-600">
                সময়: {data.range.from} — {data.range.to}
            </p>

            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 print-break">
                <Kpi
                    label="উপস্থিতির হার"
                    value={pct(tally.percentage)}
                    hint={`${tally.attended}/${tally.counted} সেশন · মোট ${data.sessionsHeld}টি সেশন হয়েছে${
                        data.notRecorded ? ` (${data.notRecorded}টিতে নাম নেই)` : ""
                    }`}
                    tone={tally.percentage !== null && tally.percentage < 75 ? "warn" : "normal"}
                />
                <Kpi
                    label="Class / Practice"
                    value={`${pct(byKind.CLASS.percentage)} / ${pct(byKind.PRACTICE.percentage)}`}
                    hint={`Class ${byKind.CLASS.attended}/${byKind.CLASS.counted} · Practice ${byKind.PRACTICE.attended}/${byKind.PRACTICE.counted}`}
                />
                <Kpi label="Late" value={tally.late} hint={`সর্বোচ্চ টানা ${streaks.longest.LATE}টি সেশন`} />
                <Kpi
                    label="Absent"
                    value={tally.absent}
                    hint={`সর্বোচ্চ টানা ${streaks.longest.ABSENT}টি সেশন`}
                    tone={tally.absent ? "warn" : "normal"}
                />
                <Kpi label="On Leave" value={tally.excused} hint="হিসাবের বাইরে" />
                <Kpi label="Field (সেশন)" value={tally.field} hint="উপস্থিত হিসেবে গোনা" />
                {showField && (
                    <Kpi
                        label="Field Practical"
                        value={`${field.trips} ট্রিপ`}
                        hint={`বাইরে মোট ${formatMinutes(field.minutes)}`}
                    />
                )}
                <Kpi
                    label="বর্তমান ধারা"
                    value={
                        streaks.current
                            ? `${streaks.current.count}× ${streaks.current.type === "LATE" ? "Late" : "Absent"}`
                            : "—"
                    }
                    hint={streaks.current ? `${streaks.current.from} থেকে ${streaks.current.to}` : "কোনো লেট/অনুপস্থিতির ধারা নেই"}
                    tone={streaks.current ? "warn" : "normal"}
                />
            </div>

            {/* Chart */}
            {data.chart.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 print-break">
                    <h2 className="font-semibold text-slate-700 text-sm mb-3">দৈনিক উপস্থিতি (সেশন)</h2>
                    <StudentAttendanceChart data={data.chart} />
                </div>
            )}

            {/* Class vs Practice + Topic-wise */}
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-x-auto print-break">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-700 text-sm">Class / Practice ও বিষয়ভিত্তিক হিসাব</h2>
                </div>
                <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-slate-500 text-xs">
                        <tr>
                            <th className="text-left px-4 py-2">বিষয়</th>
                            <th className="text-right px-3 py-2">সেশন</th>
                            <th className="text-right px-3 py-2">Present</th>
                            <th className="text-right px-3 py-2">Late</th>
                            <th className="text-right px-3 py-2">Absent</th>
                            <th className="text-right px-3 py-2">On Leave</th>
                            <th className="text-right px-3 py-2">Field</th>
                            <th className="text-right px-4 py-2">হার</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {(["CLASS", "PRACTICE"] as const).map((k) => (
                            <TopicLine
                                key={k}
                                strong
                                label={`সব ${SESSION_KIND_LABELS[k]}`}
                                sessions={byKind[k].counted + byKind[k].excused}
                                t={byKind[k]}
                            />
                        ))}
                        {data.topics.map((t) => (
                            <TopicLine
                                key={`${t.kind}-${t.topic}`}
                                label={t.topic}
                                kind={t.kind}
                                sessions={t.sessions}
                                t={t.tally}
                            />
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Timeline */}
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-700 text-sm">দিনভিত্তিক বিবরণ</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                        প্রতিটি সেশন, কে হাজিরা নিয়েছেন, নোট — সাথে সেই দিনের ছুটি ও গেট দিয়ে বের হওয়া/ঢোকার সময়।
                    </p>
                </div>
                {data.timeline.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">এই সময়ে কোনো রেকর্ড নেই।</div>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {data.timeline.map((d) => (
                            <div key={d.date} className="print-break">
                                <div className="flex items-center justify-between px-4 py-2 bg-slate-50">
                                    <span className="text-sm font-mono font-medium text-slate-700">{d.date}</span>
                                    <span className="text-xs text-slate-500">
                                        {d.sessions.length
                                            ? `${d.attended}/${d.counted} সেশন উপস্থিত · মোট ${d.sessions.length}টি`
                                            : "সেশন নেই"}
                                    </span>
                                </div>
                                <ul className="divide-y divide-slate-100">
                                    {d.sessions.map((s) => (
                                        <li key={s.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                            <span className="font-mono text-xs text-slate-500 w-12">{s.time}</span>
                                            <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${KIND_BADGE[s.kind]}`}>
                                                {SESSION_KIND_LABELS[s.kind]}
                                            </span>
                                            <span className="flex-1 min-w-[8rem] text-slate-700">{s.subject || "—"}</span>
                                            <span className="text-xs text-slate-400">{s.takenByName}</span>
                                            {s.status ? (
                                                <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_BADGE[s.status]}`}>
                                                    {ATTENDANCE_LABELS[s.status]}
                                                </span>
                                            ) : (
                                                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-50 text-slate-400">
                                                    নাম নেই
                                                </span>
                                            )}
                                            {(s.note || s.sessionNote) && (
                                                <p className="basis-full text-xs text-slate-500 pl-[3.75rem]">
                                                    {s.note && <>নোট: {s.note}</>}
                                                    {s.note && s.sessionNote && " · "}
                                                    {s.sessionNote && <>সেশন নোট: {s.sessionNote}</>}
                                                </p>
                                            )}
                                        </li>
                                    ))}
                                    {d.leaves.map((l) => (
                                        <li key={`leave-${l.id}`} className="px-4 py-2 text-xs text-slate-600 bg-amber-50/40">
                                            🗓️ {l.official ? "Official / Field ছুটি" : "ছুটি"} ({l.status}) · {l.start} → {l.end}
                                            {l.reason ? ` · ${l.reason}` : ""}
                                            {l.lateMinutes ? ` · ফিরতে ${l.lateMinutes} মিনিট দেরি` : ""}
                                        </li>
                                    ))}
                                    {d.trips.map((t, i) => (
                                        <li key={`trip-${i}`} className="px-4 py-2 text-xs text-slate-600 bg-sky-50/40">
                                            🚶 {t.official ? "Field Practical" : "গেট"}: বের {t.exitTime} → ঢোকা{" "}
                                            {t.entryTime ? `${t.entryDate ? `${t.entryDate} ` : ""}${t.entryTime}` : "এখনো বাইরে"} ·{" "}
                                            {formatMinutes(t.minutes)}
                                            {t.reason ? ` · ${t.reason}` : ""}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Corrections */}
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden print-break">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-700 text-sm">সংশোধনের আবেদন ({data.corrections.length})</h2>
                </div>
                {data.corrections.length === 0 ? (
                    <p className="p-4 text-sm text-slate-400">কোনো আবেদন নেই।</p>
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {data.corrections.map((c) => {
                            const applied = effectiveCorrectionStatus(c);
                            return (
                                <li key={c.id} className="px-4 py-3 text-sm">
                                    <div className="flex flex-wrap items-start gap-2">
                                        <p className="flex-1 min-w-0 text-slate-700">
                                            <span className="font-mono">{c.date}</span>
                                            {c.kind && (
                                                <span className="text-slate-500">
                                                    {" "}
                                                    · {sessionLabel({ kind: c.kind, subject: c.subject, time: c.time })}
                                                </span>
                                            )}{" "}
                                            · {ATTENDANCE_LABELS[c.currentStatus]} → <strong>{ATTENDANCE_LABELS[c.requestedStatus]}</strong>
                                            {applied && <span className="text-emerald-700"> · মঞ্জুর: {ATTENDANCE_LABELS[applied]}</span>}
                                        </p>
                                        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${REQUEST_BADGE[c.status]}`}>
                                            {CORRECTION_STATUS_LABELS[c.status]}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-1 break-words">{c.reason}</p>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        আবেদন: {when(c.createdAt)}
                                        {c.reviewedByName ? ` · সিদ্ধান্ত: ${c.reviewedByName}` : ""}
                                        {c.reviewNote ? ` · মন্তব্য: ${c.reviewNote}` : ""}
                                    </p>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {/* Emails */}
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-x-auto print-break">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-700 text-sm">এই ছাত্র সম্পর্কে পাঠানো ইমেইল ({data.emails.length})</h2>
                </div>
                {data.emails.length === 0 ? (
                    <p className="p-4 text-sm text-slate-400">কোনো ইমেইল যায়নি।</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs">
                            <tr>
                                <th className="text-left px-4 py-2">সময়</th>
                                <th className="text-left px-3 py-2">ধরন</th>
                                <th className="text-left px-3 py-2">বিষয়</th>
                                <th className="text-left px-3 py-2">প্রাপক</th>
                                <th className="text-left px-4 py-2">অবস্থা</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {data.emails.map((e) => (
                                <tr key={e.id}>
                                    <td className="px-4 py-2 text-xs text-slate-500 whitespace-nowrap">{when(e.createdAt)}</td>
                                    <td className="px-3 py-2 text-slate-600">{EMAIL_KIND_LABELS[e.kind] ?? e.kind}</td>
                                    <td className="px-3 py-2 text-slate-700">{e.subject}</td>
                                    <td className="px-3 py-2 text-xs text-slate-500">{e.recipients.join(", ")}</td>
                                    <td
                                        className={`px-4 py-2 text-xs font-medium ${
                                            e.status === "SENT" ? "text-emerald-700" : "text-red-600"
                                        }`}
                                    >
                                        {e.status}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

function Kpi({
    label,
    value,
    hint,
    tone = "normal",
}: {
    label: string;
    value: string | number;
    hint?: string;
    tone?: "normal" | "warn";
}) {
    return (
        <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <p className="text-xs text-slate-500">{label}</p>
            <p className={`text-2xl font-bold mt-1 ${tone === "warn" ? "text-red-600" : "text-slate-800"}`}>{value}</p>
            {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
        </div>
    );
}

function TopicLine({
    label,
    kind,
    sessions,
    t,
    strong,
}: {
    label: string;
    kind?: AttendanceSessionKind;
    sessions: number;
    t: AttendanceTally;
    strong?: boolean;
}) {
    return (
        <tr className={strong ? "bg-slate-50/60 font-semibold" : undefined}>
            <td className="px-4 py-2">
                {kind && (
                    <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded mr-2 ${KIND_BADGE[kind]}`}>
                        {SESSION_KIND_LABELS[kind]}
                    </span>
                )}
                <span className="text-slate-700">{label}</span>
            </td>
            <td className="px-3 py-2 text-right">{sessions}</td>
            <td className="px-3 py-2 text-right">{t.present}</td>
            <td className="px-3 py-2 text-right">{t.late}</td>
            <td className="px-3 py-2 text-right">{t.absent}</td>
            <td className="px-3 py-2 text-right text-slate-400">{t.excused}</td>
            <td className="px-3 py-2 text-right text-sky-700">{t.field}</td>
            <td className="px-4 py-2 text-right">{pct(t.percentage)}</td>
        </tr>
    );
}
