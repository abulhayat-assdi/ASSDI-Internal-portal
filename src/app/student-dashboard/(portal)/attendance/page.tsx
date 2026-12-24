"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import {
    ATTENDANCE_LABELS,
    CORRECTION_STATUS_LABELS,
    SESSION_KIND_LABELS,
    correctionOptions,
    type AttendanceTally,
} from "@/lib/attendance";
import { bnDigits, formatMinutes, groupByDay, kindSplit, sessionLabel, topicSummary } from "@/lib/attendanceReport";
import type { AttendanceCorrectionStatus, AttendanceSessionKind, AttendanceStatus } from "@prisma/client";

interface Entry {
    sessionId: string;
    date: string;
    takenAt: string;
    /** "HH:mm" Dhaka */
    time: string;
    kind: AttendanceSessionKind;
    subject: string;
    status: AttendanceStatus;
    note: string;
}

interface FieldTrip {
    date: string;
    exitTime: string;
    entryTime: string | null;
    minutes: number;
    reason: string;
}

interface Payload {
    tally: AttendanceTally;
    entries: Entry[];
    field: { trips: number; minutes: number; list: FieldTrip[] };
    leavePortal: boolean;
    threshold: number;
}

interface CorrectionRequest {
    id: string;
    sessionId: string;
    date: string;
    kind: AttendanceSessionKind | null;
    subject: string | null;
    time: string | null;
    currentStatus: AttendanceStatus;
    requestedStatus: AttendanceStatus;
    approvedStatus: AttendanceStatus | null;
    reason: string;
    status: AttendanceCorrectionStatus;
    reviewNote: string | null;
    createdAt: string;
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

function pct(p: number | null) {
    return p === null ? "—" : `${p}%`;
}

export default function StudentAttendancePage() {
    const [data, setData] = useState<Payload | null>(null);
    const [loading, setLoading] = useState(true);

    const [requests, setRequests] = useState<CorrectionRequest[]>([]);
    const [canApply, setCanApply] = useState(false);

    // The session the student clicked, and whether its correction form is open.
    const [selected, setSelected] = useState<string | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [requestedStatus, setRequestedStatus] = useState<AttendanceStatus | "">("");
    const [reason, setReason] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [showTrips, setShowTrips] = useState(false);

    const loadAttendance = useCallback(
        () =>
            fetch("/api/attendance/me")
                .then((r) => r.json())
                .then((d) => setData(d))
                .catch(() => undefined),
        []
    );

    const loadRequests = useCallback(
        () =>
            fetch("/api/student/attendance-corrections")
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => {
                    if (!d) return;
                    setRequests(Array.isArray(d.requests) ? d.requests : []);
                    setCanApply(Boolean(d.canApply));
                })
                .catch(() => undefined),
        []
    );

    useEffect(() => {
        Promise.all([loadAttendance(), loadRequests()]).finally(() => setLoading(false));
    }, [loadAttendance, loadRequests]);

    // A notification links here with the session it is about: open it and scroll to it.
    const linkedSession = useSearchParams().get("session");
    useEffect(() => {
        if (loading || !linkedSession) return;
        setFormOpen(false);
        setSelected(linkedSession);
        requestAnimationFrame(() =>
            document.getElementById(`session-${linkedSession}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
        );
    }, [loading, linkedSession]);

    const entries = useMemo(() => (Array.isArray(data?.entries) ? data!.entries : []), [data]);
    const days = useMemo(() => groupByDay(entries), [entries]);
    const topics = useMemo(() => topicSummary(entries), [entries]);
    const split = useMemo(() => kindSplit(entries), [entries]);

    if (loading) return <div className="p-6 text-slate-400 text-sm">লোড হচ্ছে...</div>;
    if (!data) return <div className="p-6 text-slate-400 text-sm">তথ্য পাওয়া যায়নি।</div>;

    const { tally, threshold } = data;
    const field = data.field ?? { trips: 0, minutes: 0, list: [] };
    const below = tally.percentage !== null && tally.percentage < threshold;
    // Requests come newest first, so the first one seen for a session is its latest.
    const latestBySession = new Map<string, CorrectionRequest>();
    for (const r of requests) if (!latestBySession.has(r.sessionId)) latestBySession.set(r.sessionId, r);
    const entryBySession = new Map(entries.map((e) => [e.sessionId, e]));
    /** Rejected, nothing newer about that session, and the batch is still running. */
    const canReapply = (r: CorrectionRequest) =>
        canApply && r.status === "REJECTED" && latestBySession.get(r.sessionId)?.id === r.id && entryBySession.has(r.sessionId);
    const showField = data.leavePortal || field.trips > 0 || tally.field > 0;
    const hasPractice = split.PRACTICE.counted + split.PRACTICE.excused > 0;

    const selectSession = (e: Entry) => {
        if (!canApply) return;
        setFormOpen(false);
        setReason("");
        setSelected((cur) => (cur === e.sessionId ? null : e.sessionId));
    };

    const openForm = (e: Entry) => {
        // No preset on a first request: the student has to say which status the
        // session should be. Applying again starts from what was asked before.
        const last = latestBySession.get(e.sessionId);
        const again = last?.status === "REJECTED" ? last : null;
        setRequestedStatus(again && correctionOptions(e.status).includes(again.requestedStatus) ? again.requestedStatus : "");
        setReason(again?.reason ?? "");
        setFormOpen(true);
    };

    const reapply = (r: CorrectionRequest) => {
        const entry = entryBySession.get(r.sessionId);
        if (!entry) return;
        setSelected(r.sessionId);
        openForm(entry);
        requestAnimationFrame(() =>
            document.getElementById(`session-${r.sessionId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
        );
    };

    const submit = async (e: Entry) => {
        if (!requestedStatus) {
            toast.error("সঠিক অবস্থা বেছে নিন (Late / Present / On Leave / Absent)।");
            return;
        }
        if (reason.trim().length < 5) {
            toast.error("কারণ লিখুন (কমপক্ষে ৫ অক্ষর)।");
            return;
        }
        setSubmitting(true);
        try {
            const res = await fetch("/api/student/attendance-corrections", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId: e.sessionId, requestedStatus, reason: reason.trim() }),
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || "আবেদন জমা দেওয়া যায়নি।");
            toast.success("আবেদন জমা হয়েছে — অ্যাডমিন অনুমোদন করলে হাজিরা ঠিক হয়ে যাবে।");
            setSelected(null);
            setFormOpen(false);
            setReason("");
            await loadRequests();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "আবেদন জমা দেওয়া যায়নি।");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-slate-800">আমার উপস্থিতি</h1>
                <p className="text-slate-500 text-sm mt-1">
                    প্রতিটি সেশন (Class / Practice) আলাদা করে গোনা হয়। Late ও Field উপস্থিত হিসেবে ধরা হয়; On Leave সেশনগুলো হিসাবের বাইরে থাকে।
                </p>
            </div>

            {/* Headline percentage */}
            <div
                className={`rounded-2xl p-5 sm:p-6 text-white shadow-md ${
                    below
                        ? "bg-gradient-to-r from-red-500 to-red-600"
                        : "bg-gradient-to-r from-[#059669] to-[#10b981]"
                }`}
            >
                <p className="text-sm opacity-90">সর্বমোট উপস্থিতির হার</p>
                <p className="text-4xl sm:text-5xl font-bold mt-1">{pct(tally.percentage)}</p>
                <p className="text-sm opacity-90 mt-2">
                    {tally.counted === 0
                        ? "এখনো কোনো সেশনের হাজিরা নেওয়া হয়নি।"
                        : `${bnDigits(tally.counted)}টি সেশনের মধ্যে ${bnDigits(tally.attended)}টিতে উপস্থিত।`}
                </p>
                {below && (
                    <p className="text-sm font-semibold mt-3 bg-white/20 rounded-lg px-3 py-2 inline-block">
                        ⚠️ আপনার উপস্থিতি {threshold}%-এর নিচে। নিয়মিত ক্লাসে আসুন।
                    </p>
                )}
            </div>

            {/* Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                <Stat label={ATTENDANCE_LABELS.PRESENT} value={tally.present} />
                <Stat label={ATTENDANCE_LABELS.LATE} value={tally.late} />
                <Stat label={ATTENDANCE_LABELS.ABSENT} value={tally.absent} />
                <Stat label={ATTENDANCE_LABELS.EXCUSED} value={tally.excused} />
                <Stat label="Field Practical" value={tally.field} />
            </div>

            {/* Class vs Practice */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <KindCard label="Class" t={split.CLASS} />
                {hasPractice && <KindCard label="Practice" t={split.PRACTICE} />}
            </div>

            {/* Field Practical (leave portal) */}
            {showField && (
                <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-4">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        <h2 className="font-semibold text-slate-700 text-sm">Field Practical</h2>
                        <p className="text-sm text-slate-600">
                            ট্রিপ: <strong>{bnDigits(field.trips)}</strong>
                        </p>
                        <p className="text-sm text-slate-600">
                            বাইরে ছিলেন: <strong>{formatMinutes(field.minutes)}</strong>
                        </p>
                        {field.list.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowTrips((v) => !v)}
                                className="text-xs text-emerald-700 hover:underline ml-auto"
                            >
                                {showTrips ? "লুকান" : "বিস্তারিত দেখুন"}
                            </button>
                        )}
                    </div>
                    {showTrips && (
                        <ul className="mt-3 divide-y divide-slate-100 text-sm">
                            {field.list.map((t, i) => (
                                <li key={`${t.date}-${t.exitTime}-${i}`} className="py-2 flex flex-wrap gap-x-3 gap-y-1">
                                    <span className="font-mono text-xs text-slate-500 w-24">{t.date}</span>
                                    <span className="text-slate-600">
                                        {t.exitTime} → {t.entryTime ?? "এখনো বাইরে"}
                                    </span>
                                    <span className="text-slate-500">{formatMinutes(t.minutes)}</span>
                                    {t.reason && <span className="text-slate-400 truncate">{t.reason}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            {/* Topic-wise */}
            {topics.length > 0 && (
                <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-x-auto">
                    <div className="px-4 py-3 border-b border-slate-100">
                        <h2 className="font-semibold text-slate-700 text-sm">বিষয়ভিত্তিক হিসাব</h2>
                    </div>
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs">
                            <tr>
                                <th className="text-left px-4 py-2">বিষয়</th>
                                <th className="text-right px-3 py-2">সেশন</th>
                                <th className="text-right px-3 py-2">উপস্থিত</th>
                                <th className="text-right px-3 py-2">Late</th>
                                <th className="text-right px-3 py-2">Absent</th>
                                <th className="text-right px-4 py-2">হার</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {topics.map((t) => (
                                <tr key={`${t.kind}-${t.topic}`}>
                                    <td className="px-4 py-2">
                                        <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded mr-2 ${KIND_BADGE[t.kind]}`}>
                                            {SESSION_KIND_LABELS[t.kind]}
                                        </span>
                                        <span className="text-slate-700">{t.topic}</span>
                                    </td>
                                    <td className="px-3 py-2 text-right">{t.sessions}</td>
                                    <td className="px-3 py-2 text-right">{t.tally.attended}</td>
                                    <td className="px-3 py-2 text-right">{t.tally.late}</td>
                                    <td className="px-3 py-2 text-right">{t.tally.absent}</td>
                                    <td className="px-4 py-2 text-right font-semibold text-slate-700">{pct(t.tally.percentage)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* History, grouped by day */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-700 text-sm">দিনভিত্তিক রেকর্ড</h2>
                    {canApply && entries.length > 0 && (
                        <p className="text-xs text-slate-400 mt-0.5">
                            কোনো সেশনের হাজিরা ভুল থাকলে সেই সেশনে ক্লিক করে সংশোধনের আবেদন করুন।
                        </p>
                    )}
                </div>
                {days.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">কোনো রেকর্ড নেই।</div>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {days.map((day) => (
                            <div key={day.date}>
                                <div className="flex items-center justify-between px-4 py-2 bg-slate-50">
                                    <span className="text-sm font-mono font-medium text-slate-600">{day.date}</span>
                                    <span className="text-xs text-slate-500">
                                        {day.counted === 0
                                            ? `${bnDigits(day.sessions.length)}টি সেশন (ছুটি)`
                                            : `${bnDigits(day.attended)}/${bnDigits(day.counted)} সেশন`}
                                    </span>
                                </div>
                                <ul className="divide-y divide-slate-100">
                                    {day.sessions.map((e) => {
                                        const isSelected = selected === e.sessionId;
                                        const latest = latestBySession.get(e.sessionId);
                                        const hasPending = latest?.status === "PENDING";
                                        const rejected = latest?.status === "REJECTED" ? latest : null;
                                        return (
                                            <li key={e.sessionId} id={`session-${e.sessionId}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => selectSession(e)}
                                                    aria-expanded={canApply ? isSelected : undefined}
                                                    className={`w-full flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 min-h-12 text-left ${
                                                        canApply ? "hover:bg-slate-50 cursor-pointer" : "cursor-default"
                                                    } ${isSelected ? "bg-slate-50" : ""}`}
                                                >
                                                    <span className="text-xs font-mono text-slate-500 w-12 shrink-0">{e.time}</span>
                                                    <span
                                                        className={`text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0 ${KIND_BADGE[e.kind]}`}
                                                    >
                                                        {SESSION_KIND_LABELS[e.kind]}
                                                    </span>
                                                    <span className="flex-1 min-w-0 truncate text-sm text-slate-600">
                                                        {e.subject || (e.kind === "PRACTICE" ? "প্র্যাকটিস" : "ক্লাস")}
                                                    </span>
                                                    {hasPending && (
                                                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                                                            আবেদন অপেক্ষমাণ
                                                        </span>
                                                    )}
                                                    {rejected && (
                                                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-50 text-red-700">
                                                            আবেদন নাকচ
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_BADGE[e.status]}`}
                                                    >
                                                        {ATTENDANCE_LABELS[e.status]}
                                                    </span>
                                                </button>

                                                {isSelected && (
                                                    <div className="px-4 pb-4 bg-slate-50">
                                                        {rejected && (
                                                            <div className="mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800">
                                                                <p className="font-semibold">আপনার আগের আবেদনটি নাকচ হয়েছে।</p>
                                                                <p className="mt-0.5 break-words">
                                                                    {rejected.reviewNote
                                                                        ? `অ্যাডমিনের মন্তব্য: ${rejected.reviewNote}`
                                                                        : "কোনো মন্তব্য দেওয়া হয়নি।"}
                                                                </p>
                                                            </div>
                                                        )}
                                                        {!canApply ? null : hasPending ? (
                                                            <p className="text-sm text-slate-500">
                                                                এই সেশনের জন্য আপনার একটি আবেদন অ্যাডমিনের অনুমোদনের অপেক্ষায় আছে।
                                                            </p>
                                                        ) : !formOpen ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openForm(e)}
                                                                className="text-sm px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                                                            >
                                                                {rejected ? "🔁 আবার আবেদন করুন" : "✏️ এই সেশনের সংশোধনের আবেদন"}
                                                            </button>
                                                        ) : (
                                                            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                                                                <p className="text-sm text-slate-600">
                                                                    {e.date} · {sessionLabel(e)} — রেকর্ডে আছে{" "}
                                                                    <strong>{ATTENDANCE_LABELS[e.status]}</strong>। অ্যাডমিন অনুমোদন
                                                                    করলে তবেই হাজিরা বদলাবে।
                                                                </p>
                                                                <div>
                                                                    <label className="block text-xs text-slate-500 mb-1">
                                                                        সঠিক অবস্থা <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <select
                                                                        required
                                                                        value={requestedStatus}
                                                                        onChange={(ev) =>
                                                                            setRequestedStatus(ev.target.value as AttendanceStatus)
                                                                        }
                                                                        className="w-full sm:w-60 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                                                    >
                                                                        <option value="" disabled>
                                                                            — বেছে নিন —
                                                                        </option>
                                                                        {correctionOptions(e.status).map((s) => (
                                                                            <option key={s} value={s}>
                                                                                {ATTENDANCE_LABELS[s]}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                                <div>
                                                                    <label className="block text-xs text-slate-500 mb-1">
                                                                        কারণ / বিবরণ
                                                                    </label>
                                                                    <textarea
                                                                        value={reason}
                                                                        onChange={(ev) => setReason(ev.target.value)}
                                                                        rows={3}
                                                                        maxLength={500}
                                                                        placeholder="যেমন: সেই সেশনে ছিলাম, রোল কলের সময় বাইরে ছিলাম।"
                                                                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                                                    />
                                                                </div>
                                                                <div className="flex gap-2 [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:min-h-11">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => submit(e)}
                                                                        disabled={submitting}
                                                                        className="bg-emerald-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-60"
                                                                    >
                                                                        {submitting ? "জমা হচ্ছে..." : "জমা দিন"}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setFormOpen(false)}
                                                                        disabled={submitting}
                                                                        className="px-5 py-2 rounded-lg text-sm font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
                                                                    >
                                                                        বাতিল
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* The student's own correction requests */}
            {requests.length > 0 && (
                <div className="space-y-2">
                    <h2 className="font-semibold text-slate-700 text-sm">আমার সংশোধন আবেদন</h2>
                    {requests.map((r) => (
                        <div key={r.id} className="bg-white rounded-xl border border-slate-100 shadow-sm px-4 py-3">
                            <div className="flex items-start gap-3">
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm text-slate-700">
                                        <span className="font-mono">{r.date}</span>
                                        {r.kind && (
                                            <span className="text-slate-500">
                                                {" "}
                                                · {sessionLabel({ kind: r.kind, subject: r.subject, time: r.time })}
                                            </span>
                                        )}{" "}
                                        · {ATTENDANCE_LABELS[r.currentStatus]} →{" "}
                                        <strong>{ATTENDANCE_LABELS[r.requestedStatus]}</strong>
                                    </p>
                                    {r.status === "APPROVED" && (
                                        <p className="text-xs text-emerald-700 mt-1">
                                            মঞ্জুর হয়েছে:{" "}
                                            <strong>
                                                {ATTENDANCE_LABELS[r.approvedStatus ?? r.requestedStatus]}
                                            </strong>{" "}
                                            হিসেবে
                                        </p>
                                    )}
                                    <p className="text-xs text-slate-500 mt-1 break-words">{r.reason}</p>
                                    {r.reviewNote && (
                                        <p
                                            className={`text-xs mt-1 break-words ${r.status === "REJECTED" ? "font-medium text-red-700" : "text-slate-500"}`}
                                        >
                                            অ্যাডমিনের মন্তব্য: {r.reviewNote}
                                        </p>
                                    )}
                                    {canReapply(r) && (
                                        <button
                                            type="button"
                                            onClick={() => reapply(r)}
                                            className="mt-2 min-h-10 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
                                        >
                                            🔁 আবার আবেদন করুন
                                        </button>
                                    )}
                                </div>
                                <span
                                    className={`shrink-0 text-xs font-medium px-2.5 py-1 rounded-full ${REQUEST_BADGE[r.status]}`}
                                >
                                    {CORRECTION_STATUS_LABELS[r.status]}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

function Stat({ label, value }: { label: string; value: number }) {
    return (
        <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-2xl font-bold mt-1 text-slate-800">{value}</p>
        </div>
    );
}

function KindCard({ label, t }: { label: string; t: AttendanceTally }) {
    return (
        <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <div className="flex items-baseline justify-between">
                <p className="text-sm font-semibold text-slate-700">{label}</p>
                <p className="text-xl font-bold text-slate-800">{pct(t.percentage)}</p>
            </div>
            <p className="text-xs text-slate-500 mt-1">
                {bnDigits(t.counted)}টি সেশনের মধ্যে {bnDigits(t.attended)}টিতে উপস্থিত · Late {t.late} · Absent {t.absent}
                {t.excused ? ` · On Leave ${t.excused}` : ""}
            </p>
        </div>
    );
}
