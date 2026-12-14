"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import type { AttendanceStatus } from "@prisma/client";
import { isInRollCall, today as todayStr } from "@/lib/attendance";
import { useConfirm } from "@/contexts/ConfirmContext";
import SessionCard from "@/components/attendance/SessionCard";
import RollCallEditor from "@/components/attendance/RollCallEditor";
import type { RollCallSession, RollCallStudent, RollCallTeacher } from "@/components/attendance/rollCallTypes";

interface Batch {
    id: string;
    name: string;
    status?: "active" | "archived";
}

/** null = the day's list; "new" = taking a new roll call; a session = correcting it. */
type EditorState = null | "new" | RollCallSession;

export default function AttendancePage() {
    const confirm = useConfirm();
    const [batches, setBatches] = useState<Batch[]>([]);
    const [batchName, setBatchName] = useState("");
    const [date, setDate] = useState(todayStr());

    const [students, setStudents] = useState<RollCallStudent[]>([]);
    const [teachers, setTeachers] = useState<RollCallTeacher[]>([]);
    const [sessions, setSessions] = useState<RollCallSession[]>([]);
    const [recentSubjects, setRecentSubjects] = useState<string[]>([]);
    const [canDelete, setCanDelete] = useState(false);
    const [away, setAway] = useState<Map<string, AttendanceStatus>>(new Map());

    const [loading, setLoading] = useState(false);
    const [editor, setEditor] = useState<EditorState>(null);

    useEffect(() => {
        fetch("/api/schedule/batches")
            .then((r) => r.json())
            .then((d: Batch[] | { error: string }) => {
                if (Array.isArray(d)) {
                    // Roll call is only for running batches — completed ones are archived.
                    const running = d.filter((b) => b.status !== "archived");
                    setBatches(running);
                    if (running.length) setBatchName((cur) => cur || running[0].name);
                }
            })
            .catch(() => toast.error("ব্যাচ তালিকা লোড করা যায়নি।"));

        fetch("/api/attendance/teachers")
            .then((r) => r.json())
            .then((d) => Array.isArray(d.teachers) && setTeachers(d.teachers))
            .catch(() => toast.error("শিক্ষক তালিকা লোড করা যায়নি।"));
    }, []);

    /** The batch roster, the day's roll calls and who is away (leave / field). */
    const loadSeq = useRef(0);
    const loadDay = useCallback(async () => {
        if (!batchName) return;
        // A slower answer for the previous batch / date must not overwrite this one.
        const seq = ++loadSeq.current;
        const stale = () => seq !== loadSeq.current;
        setLoading(true);
        setSessions([]);
        setAway(new Map());
        try {
            const q = `batchName=${encodeURIComponent(batchName)}&date=${date}`;
            const [rosterRes, sessionRes, leaveRes] = await Promise.all([
                fetch(`/api/batch-info?batchName=${encodeURIComponent(batchName)}`),
                fetch(`/api/attendance/sessions?${q}`),
                fetch(`/api/attendance/leaves?${q}`),
            ]);
            const leaveData: { items?: { studentId: string; status: AttendanceStatus }[] } = leaveRes.ok
                ? await leaveRes.json().catch(() => ({}))
                : {};
            const roster: RollCallStudent[] = await rosterRes.json();
            const day = await sessionRes.json();
            if (stale()) return;
            setAway(new Map((leaveData.items ?? []).map((i) => [i.studentId, i.status])));

            // Incomplete / Expelled students are out of the batch: no roll call for them.
            setStudents((Array.isArray(roster) ? roster : []).filter((s) => isInRollCall(s.courseStatus)));

            if (!sessionRes.ok) throw new Error(day.error);
            setSessions(day.sessions ?? []);
            setRecentSubjects(day.recentSubjects ?? []);
            setCanDelete(!!day.canDelete);
        } catch {
            if (!stale()) toast.error("এই দিনের রোল কল লোড করা যায়নি।");
        } finally {
            if (!stale()) setLoading(false);
        }
    }, [batchName, date]);

    useEffect(() => {
        setEditor(null);
        loadDay();
    }, [loadDay]);

    /**
     * Who is outside changes through the day, so it is read again right when a
     * roll call is opened (the page may have been open since the morning).
     */
    const [opening, setOpening] = useState(false);
    const openEditor = async (target: RollCallSession | "new") => {
        setOpening(true);
        try {
            const res = await fetch(`/api/attendance/leaves?batchName=${encodeURIComponent(batchName)}&date=${date}`);
            if (res.ok) {
                const data: { items?: { studentId: string; status: AttendanceStatus }[] } = await res.json();
                setAway(new Map((data.items ?? []).map((i) => [i.studentId, i.status])));
            }
        } catch {
            /* keep what was loaded with the page */
        } finally {
            setOpening(false);
        }
        setEditor(target);
    };

    const onSaved = (saved: RollCallSession) => {
        setSessions((list) => {
            const i = list.findIndex((s) => s.id === saved.id);
            if (i === -1) return [...list, saved];
            const next = [...list];
            next[i] = saved;
            return next;
        });
        if (saved.kind === "CLASS" && saved.subject && !recentSubjects.includes(saved.subject)) {
            setRecentSubjects((r) => [saved.subject, ...r]);
        }
        setEditor(null);
    };

    const remove = async (s: RollCallSession) => {
        const ok = await confirm({
            title: "রোল কল মুছবেন?",
            message: `${s.subject || (s.kind === "PRACTICE" ? "Practice" : "Class")} — এই রোল কলের সব রেকর্ড ও সংশোধন-আবেদন মুছে যাবে।`,
            confirmText: "হ্যাঁ, মুছুন",
            variant: "danger",
        });
        if (!ok) return;
        const res = await fetch(`/api/attendance/sessions?id=${encodeURIComponent(s.id)}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            toast.error(data.error || "মুছে ফেলা যায়নি।");
            return;
        }
        setSessions((list) => list.filter((x) => x.id !== s.id));
        toast.success("রোল কল মুছে ফেলা হয়েছে।");
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-slate-800">অ্যাটেনডেন্স</h1>
                <p className="text-slate-500 text-sm mt-1">
                    প্রতিটি ক্লাসে এবং প্র্যাকটিসের সময় আলাদা রোল কল — দিনে যতবার দরকার। যে শিক্ষক উপস্থিত তিনি
                    নিজের নাম বেছে পাসওয়ার্ড দেবেন; রেকর্ডে তাঁর নাম ও সময় স্বয়ংক্রিয়ভাবে থাকবে।
                </p>
            </div>

            {/* Selectors */}
            <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs text-slate-500 mb-1">ব্যাচ</label>
                    <select
                        value={batchName}
                        onChange={(e) => setBatchName(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                        {batches.length === 0 && <option value="">ব্যাচ নেই</option>}
                        {batches.map((b) => (
                            <option key={b.id} value={b.name}>
                                {b.name}
                            </option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="block text-xs text-slate-500 mb-1">তারিখ</label>
                    <input
                        type="date"
                        value={date}
                        max={todayStr()}
                        onChange={(e) => e.target.value && setDate(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                </div>
            </div>

            {editor ? (
                <RollCallEditor
                    key={editor === "new" ? "new" : editor.id}
                    batchName={batchName}
                    date={date}
                    students={students}
                    teachers={teachers}
                    away={away}
                    recentSubjects={recentSubjects}
                    session={editor === "new" ? null : editor}
                    onSaved={onSaved}
                    onCancel={() => setEditor(null)}
                />
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-lg font-semibold text-slate-800">
                            এই দিনের রোল কল{" "}
                            <span className="text-sm font-normal text-slate-500">({sessions.length})</span>
                        </h2>
                        <span className="flex-1" />
                        <button
                            onClick={() => openEditor("new")}
                            disabled={loading || opening || !batchName || students.length === 0}
                            className="w-full sm:w-auto bg-emerald-600 text-white px-5 py-2.5 rounded-xl hover:bg-emerald-700 transition font-medium text-sm disabled:opacity-60"
                        >
                            {opening ? "লোড হচ্ছে…" : "+ নতুন রোল কল (New session)"}
                        </button>
                    </div>

                    {loading ? (
                        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-10 text-center text-slate-400 text-sm">
                            লোড হচ্ছে...
                        </div>
                    ) : students.length === 0 ? (
                        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-10 text-center text-slate-400 text-sm">
                            এই ব্যাচে কোনো ছাত্র পাওয়া যায়নি।
                        </div>
                    ) : sessions.length === 0 ? (
                        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-10 text-center text-slate-400 text-sm">
                            এই দিনে এখনো কোনো রোল কল নেওয়া হয়নি।
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {sessions.map((s, i) => (
                                <SessionCard
                                    key={s.id}
                                    session={s}
                                    index={i + 1}
                                    onOpen={() => openEditor(s)}
                                    onDelete={canDelete ? () => remove(s) : undefined}
                                />
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
