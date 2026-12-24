"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import type { AttendanceSessionKind, AttendanceStatus } from "@prisma/client";
import { ATTENDANCE_LABELS, SESSION_KINDS, SESSION_KIND_LABELS, dhakaTime } from "@/lib/attendance";
import { countStatuses, prefillMarks } from "@/lib/attendanceSession";
import ProfilePhoto from "@/components/ui/ProfilePhoto";
import {
    KIND_STYLE,
    STATUS_ORDER,
    STATUS_STYLE,
    type RollCallSession,
    type RollCallStudent,
    type RollCallTeacher,
} from "./rollCallTypes";

const inputCls =
    "w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500";

/**
 * Takes a new roll call (session = null) or corrects an existing one.
 * Marks start PRESENT, or On Leave / Field for students the leave feed says
 * are away; the teacher present signs it with their own password.
 */
export default function RollCallEditor({
    batchName,
    date,
    students,
    teachers,
    away,
    recentSubjects,
    session,
    onSaved,
    onCancel,
}: {
    batchName: string;
    date: string;
    students: RollCallStudent[];
    teachers: RollCallTeacher[];
    away: ReadonlyMap<string, AttendanceStatus>;
    recentSubjects: string[];
    session: RollCallSession | null;
    onSaved: (session: RollCallSession) => void;
    onCancel: () => void;
}) {
    const [kind, setKind] = useState<AttendanceSessionKind>(session?.kind ?? "CLASS");
    const [subject, setSubject] = useState(session?.subject ?? "");
    const [note, setNote] = useState(session?.note ?? "");
    const [marks, setMarks] = useState<Record<string, AttendanceStatus>>(() => {
        const base = prefillMarks(
            students.map((s) => s.id),
            away
        );
        // Re-opening: what was saved wins. Anyone who joined the batch after
        // it was taken starts from the pre-fill rather than silently unmarked.
        if (session) for (const r of session.records) if (r.studentId in base) base[r.studentId] = r.status;
        return base;
    });
    // Deliberately not remembered between saves — the screen is shared.
    const [teacherId, setTeacherId] = useState("");
    const [teacherPassword, setTeacherPassword] = useState("");
    const [saving, setSaving] = useState(false);

    const counts = useMemo(
        () => countStatuses(students.map((s) => ({ status: marks[s.id] ?? "PRESENT" }))),
        [students, marks]
    );

    const setAll = (status: AttendanceStatus) =>
        setMarks(Object.fromEntries(students.map((s) => [s.id, status])));

    const save = async () => {
        if (!students.length) return;
        if (kind === "CLASS" && !subject.trim()) {
            toast.error("ক্লাসের টপিক / বিষয় লিখুন।");
            return;
        }
        if (!teacherId) {
            toast.error("কোন শিক্ষক অ্যাটেনডেন্স নিচ্ছেন সেটা বেছে নিন।");
            return;
        }
        if (!teacherPassword) {
            toast.error("শিক্ষকের পাসওয়ার্ড দিন।");
            return;
        }
        setSaving(true);
        try {
            const records = students.map((s) => ({ studentId: s.id, status: marks[s.id] ?? "PRESENT", note: "" }));
            const common = { kind, subject: subject.trim(), note: note.trim(), teacherId, teacherPassword, records };
            const res = await fetch("/api/attendance/sessions", {
                method: session ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(session ? { id: session.id, ...common } : { batchName, date, ...common }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "সেভ করা যায়নি।");
            // Never leave a password sitting in a shared browser.
            setTeacherPassword("");
            toast.success(
                session
                    ? "সংশোধন সেভ হয়েছে।"
                    : `অ্যাটেনডেন্স সেভ হয়েছে — ${data.session.takenByName}, ${dhakaTime(new Date(data.session.takenAt))}`
            );
            onSaved(data.session);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "সেভ করা যায়নি।");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-slate-800">
                    {session ? "রোল কল সংশোধন" : "নতুন রোল কল"}
                </h2>
                {session && (
                    <span className="text-xs text-slate-500">
                        {dhakaTime(new Date(session.takenAt))} · নিয়েছেন {session.takenByName || "অজানা"}
                    </span>
                )}
                <span className="flex-1" />
                <button
                    onClick={onCancel}
                    className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                >
                    ← ফিরে যান
                </button>
            </div>

            {/* Kind + topic */}
            <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 space-y-3">
                <div>
                    <label className="block text-xs text-slate-500 mb-1">ধরন (Type)</label>
                    <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
                        {SESSION_KINDS.map((k) => (
                            <button
                                key={k}
                                onClick={() => setKind(k)}
                                aria-pressed={kind === k}
                                className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
                                    kind === k
                                        ? `${KIND_STYLE[k]} border-transparent`
                                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                }`}
                            >
                                {SESSION_KIND_LABELS[k]}
                                <span className="block text-[10px] font-normal opacity-75">
                                    {k === "CLASS" ? "ক্লাস" : "প্র্যাকটিস / হেডকাউন্ট"}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">
                        {kind === "CLASS" ? "টপিক / বিষয় (আবশ্যক)" : "লেবেল (ঐচ্ছিক)"}
                    </label>
                    <input
                        type="text"
                        value={subject}
                        maxLength={120}
                        onChange={(e) => setSubject(e.target.value)}
                        list={kind === "CLASS" ? "rollcall-subjects" : undefined}
                        placeholder={kind === "CLASS" ? "যেমন: Sales Mastery" : "যেমন: Evening practice"}
                        className={inputCls}
                    />
                    <datalist id="rollcall-subjects">
                        {recentSubjects.map((s) => (
                            <option key={s} value={s} />
                        ))}
                    </datalist>
                    {kind === "CLASS" && recentSubjects.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                            {recentSubjects.slice(0, 8).map((s) => (
                                <button
                                    key={s}
                                    onClick={() => setSubject(s)}
                                    className={`text-xs px-2 py-1 rounded-full border ${
                                        subject.trim() === s
                                            ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                    }`}
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Summary + bulk actions */}
            <div className="flex flex-wrap items-center gap-3">
                {STATUS_ORDER.map((s) => (
                    <span key={s} className="text-sm text-slate-600">
                        {ATTENDANCE_LABELS[s]}: <strong>{counts[s]}</strong>
                    </span>
                ))}
                <span className="flex-1" />
                <button
                    onClick={() => setAll("PRESENT")}
                    className="text-xs px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                >
                    All Present
                </button>
                <button
                    onClick={() => setAll("ABSENT")}
                    className="text-xs px-3 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100"
                >
                    All Absent
                </button>
            </div>

            {/* Roster */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
                {students.length === 0 ? (
                    <div className="p-10 text-center text-slate-400 text-sm">এই ব্যাচে কোনো ছাত্র পাওয়া যায়নি।</div>
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {students.map((s) => {
                            const current = marks[s.id] ?? "PRESENT";
                            const awayStatus = away.get(s.id);
                            return (
                                <li key={s.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-4 py-3">
                                    <div className="flex items-center gap-3 flex-1 min-w-0">
                                        <span className="w-8 shrink-0 text-xs font-mono text-slate-400">{s.roll}</span>
                                        <ProfilePhoto
                                            photo={s.photo}
                                            name={s.name}
                                            caption={`${batchName} · রোল ${s.roll}`}
                                        />
                                        <span className="truncate text-sm font-medium text-slate-700">{s.name}</span>
                                        {awayStatus && (
                                            <span
                                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_STYLE[awayStatus].pill}`}
                                            >
                                                {awayStatus === "FIELD"
                                                    ? "Field work"
                                                    : awayStatus === "LATE"
                                                      ? "Leave over · not back"
                                                      : "On leave (outside)"}
                                            </span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-5 sm:flex rounded-lg border border-slate-200 overflow-hidden shrink-0">
                                        {STATUS_ORDER.map((status) => {
                                            const active = current === status;
                                            const style = STATUS_STYLE[status];
                                            return (
                                                <button
                                                    key={status}
                                                    onClick={() => setMarks((m) => ({ ...m, [s.id]: status }))}
                                                    aria-pressed={active}
                                                    className={`px-2 sm:px-3 py-1.5 text-xs font-medium transition-colors ${
                                                        active ? style.on : `bg-white ${style.off}`
                                                    }`}
                                                >
                                                    {ATTENDANCE_LABELS[status]}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {/* Note + signature + save */}
            {students.length > 0 && (
                <div className="space-y-3">
                    <input
                        type="text"
                        value={note}
                        maxLength={500}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="এই সেশন সম্পর্কে নোট (ঐচ্ছিক)"
                        className={inputCls}
                    />

                    {/* The signature. The record carries this teacher's name,
                        whoever is signed in on the device. */}
                    <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                        <p className="text-sm font-semibold text-slate-700 mb-3">
                            {session ? "কে সংশোধন করছেন?" : "কে অ্যাটেনডেন্স নিচ্ছেন?"}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs text-slate-500 mb-1">শিক্ষক</label>
                                <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={inputCls}>
                                    <option value="">— নাম বেছে নিন —</option>
                                    {teachers.map((t) => (
                                        <option key={t.id} value={t.id}>
                                            {t.displayName}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs text-slate-500 mb-1">পাসওয়ার্ড</label>
                                <input
                                    type="password"
                                    value={teacherPassword}
                                    onChange={(e) => setTeacherPassword(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && !saving && save()}
                                    autoComplete="off"
                                    placeholder="আপনার পোর্টাল পাসওয়ার্ড"
                                    className={inputCls}
                                />
                            </div>
                        </div>
                        <p className="text-xs text-slate-400 mt-2">
                            {session
                                ? "যিনি রোল কল নিয়েছিলেন ও যখন নিয়েছিলেন তা বদলাবে না; সংশোধনকারীর নাম লগে থাকবে।"
                                : "রেকর্ডে এই শিক্ষকের নাম ও সেভ করার সময় স্বয়ংক্রিয়ভাবে সংরক্ষিত থাকবে।"}
                        </p>
                    </div>

                    <button
                        onClick={save}
                        disabled={saving}
                        className="w-full sm:w-auto bg-emerald-600 text-white px-6 py-2.5 rounded-xl hover:bg-emerald-700 transition font-medium text-sm disabled:opacity-60"
                    >
                        {saving ? "সেভ হচ্ছে..." : session ? "সংশোধন সেভ করুন" : "অ্যাটেনডেন্স সেভ করুন"}
                    </button>
                </div>
            )}
        </div>
    );
}
