"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Counts = Record<string, number>;
type BatchRow = {
    batchId: string;
    name: string;
    status: string;
    students: number;
    map: { lpCourseId: number; lpBatchId: number; lpBatchNumber: number; enabled: boolean } | null;
    accounts: Counts;
};
type Problem = { accountId: string; kind: string; name: string; detail: string; mobile: string; status: string; lastError: string; updatedAt: string };
type Status = {
    configured: boolean;
    featureEnabled: boolean;
    portalUrl: string;
    courseMap: { lpCourseId: number; lpCourseName: string } | null;
    batches: BatchRow[];
    counts: Counts;
    problems: Problem[];
};
type LpCourse = { id: number; name: string };
type LpBatch = { id: number; course_id: number; number: number; name: string; is_active: boolean };
type SyncRow = { batchStudentId: string; roll: string; name: string; mobile: string; action: string; detail: string; status?: string };
type SyncResult = { batchId: string; applied: boolean; lpBatch: { id: number; name: string; isActive: boolean } | null; counts: Counts; rows: SyncRow[] };

const ACTION_LABEL: Record<string, string> = {
    ok: "Already linked",
    link: "Link existing",
    link_warning: "Link (warning)",
    move: "Move to this batch",
    create: "Create account",
    error: "Problem",
};
const ACTION_STYLE: Record<string, string> = {
    ok: "bg-slate-100 text-slate-700",
    link: "bg-emerald-50 text-emerald-700",
    link_warning: "bg-amber-50 text-amber-700",
    move: "bg-indigo-50 text-indigo-700",
    create: "bg-blue-50 text-blue-700",
    error: "bg-red-50 text-red-700",
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data as T;
}

export default function LeavePortalSetupPage() {
    const [status, setStatus] = useState<Status | null>(null);
    const [lpCourses, setLpCourses] = useState<LpCourse[]>([]);
    const [lpBatches, setLpBatches] = useState<LpBatch[]>([]);
    const [lpError, setLpError] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState("");
    const [courseChoice, setCourseChoice] = useState<number | "">("");
    const [draft, setDraft] = useState<Record<string, { lpBatchId: number | null; enabled: boolean }>>({});
    const [sync, setSync] = useState<SyncResult | null>(null);

    const load = useCallback(async () => {
        setError("");
        try {
            const s = await api<Status>("/api/admin/leave-portal");
            setStatus(s);
            setCourseChoice(s.courseMap?.lpCourseId ?? "");
            setDraft(Object.fromEntries(s.batches.map((b) => [b.batchId, { lpBatchId: b.map?.lpBatchId ?? null, enabled: b.map?.enabled ?? true }])));
            if (s.configured) {
                try {
                    const q = s.courseMap ? `?lpCourseId=${s.courseMap.lpCourseId}` : "";
                    const lp = await api<{ courses: LpCourse[]; batches?: LpBatch[] }>(`/api/admin/leave-portal/lp${q}`);
                    setLpCourses(lp.courses);
                    setLpBatches(lp.batches ?? []);
                    setLpError("");
                } catch (e) {
                    setLpError(e instanceof Error ? e.message : "Leave portal could not be reached");
                }
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "Failed to load");
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const run = async (label: string, fn: () => Promise<void>) => {
        setBusy(label);
        setError("");
        setNotice("");
        try {
            await fn();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Failed");
        } finally {
            setBusy("");
        }
    };

    const saveCourse = () =>
        run("course", async () => {
            if (courseChoice === "") throw new Error("Choose a leave-portal course");
            const r = await api<{ lpCourseName: string; disabledBatchMaps: number }>("/api/admin/leave-portal/maps", {
                method: "PUT",
                body: JSON.stringify({ lpCourseId: courseChoice }),
            });
            setNotice(`Course mapped to "${r.lpCourseName}".${r.disabledBatchMaps ? ` ${r.disabledBatchMaps} batch map(s) of another course were switched off.` : ""}`);
            await load();
        });

    const saveBatches = () =>
        run("batches", async () => {
            if (!status) return;
            const maps = status.batches
                .filter((b) => {
                    const d = draft[b.batchId];
                    return d && (d.lpBatchId !== (b.map?.lpBatchId ?? null) || (d.lpBatchId !== null && d.enabled !== (b.map?.enabled ?? true)));
                })
                .map((b) => ({ batchId: b.batchId, lpBatchId: draft[b.batchId].lpBatchId, enabled: draft[b.batchId].enabled }));
            if (maps.length === 0) {
                setNotice("Nothing changed.");
                return;
            }
            await api("/api/admin/leave-portal/maps", { method: "PUT", body: JSON.stringify({ maps }) });
            setNotice(`Saved ${maps.length} batch map(s).`);
            await load();
        });

    const runSync = (batchId: string, apply: boolean) =>
        run(`${apply ? "apply" : "preview"}:${batchId}`, async () => {
            if (apply && !window.confirm("Create / link Leave Portal accounts for this batch now?")) return;
            const r = await api<SyncResult>("/api/admin/leave-portal/sync", { method: "POST", body: JSON.stringify({ batchId, apply }) });
            setSync(r);
            if (apply) await load();
        });

    const retry = (accountId: string) =>
        run(`retry:${accountId}`, async () => {
            const r = await api<{ status: string; message: string }>("/api/admin/leave-portal/retry", { method: "POST", body: JSON.stringify({ accountId }) });
            setNotice(`Retry: ${r.status}${r.message ? ` — ${r.message}` : ""}`);
            await load();
        });

    const batchName = useMemo(() => new Map(status?.batches.map((b) => [b.batchId, b.name]) ?? []), [status]);

    if (!status) {
        return <div className="max-w-6xl mx-auto p-6 text-slate-500">{error || "Loading…"}</div>;
    }

    return (
        <div className="max-w-6xl mx-auto space-y-5">
            <div>
                <h1 className="text-2xl font-bold text-slate-900">Leave Portal Setup</h1>
                <p className="text-sm text-slate-500 mt-1">
                    Map this course and its batches to the institute&apos;s Leave Portal. Students of mapped batches and staff of this
                    course open it from this portal without a password; accounts are linked by mobile number or created.
                </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 text-sm">
                <div className={`rounded-xl border p-3 ${status.configured ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                    <div className="font-medium">{status.configured ? "Connected" : "Not configured"}</div>
                    <div className="text-xs text-slate-600 break-all">{status.configured ? status.portalUrl : "Set LEAVE_PORTAL_SUPABASE_URL and LEAVE_PORTAL_SERVICE_ROLE_KEY on the server."}</div>
                </div>
                <div className={`rounded-xl border p-3 ${status.featureEnabled ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
                    <div className="font-medium">Feature {status.featureEnabled ? "ON" : "OFF"}</div>
                    <div className="text-xs text-slate-600">
                        {status.featureEnabled ? "Leave pages open the Leave Portal." : "The super admin turns on “Leave Portal” for this course; until then the old leave pages are used."}
                    </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="font-medium">Accounts</div>
                    <div className="text-xs text-slate-600">
                        {status.counts.LINKED ?? 0} linked · {status.counts.CREATED ?? 0} created · {status.counts.WARNING ?? 0} warnings · {status.counts.ERROR ?? 0} problems
                    </div>
                </div>
            </div>

            {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">{error}</div>}
            {notice && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm">{notice}</div>}
            {lpError && <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 text-sm">Leave Portal: {lpError}</div>}

            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <h2 className="font-semibold text-slate-800">1. Course</h2>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="text-sm">
                        <span className="block text-slate-600 mb-1">Leave-portal course</span>
                        <select
                            value={courseChoice}
                            onChange={(e) => setCourseChoice(e.target.value ? Number(e.target.value) : "")}
                            className="border border-slate-300 rounded-lg px-3 py-2 bg-white min-w-[280px]"
                            disabled={!status.configured || lpCourses.length === 0}
                        >
                            <option value="">{status.courseMap ? status.courseMap.lpCourseName : "Choose…"}</option>
                            {lpCourses.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button
                        type="button"
                        onClick={saveCourse}
                        disabled={busy !== "" || courseChoice === "" || courseChoice === status.courseMap?.lpCourseId}
                        className="px-4 py-2 rounded-lg bg-[#059669] text-white text-sm disabled:opacity-50"
                    >
                        {busy === "course" ? "Saving…" : "Save course"}
                    </button>
                </div>
                <p className="text-xs text-slate-500">Our teachers become Teachers and our course admins become In-charges of this course in the Leave Portal.</p>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold text-slate-800">2. Batches</h2>
                    <button
                        type="button"
                        onClick={saveBatches}
                        disabled={busy !== "" || !status.courseMap}
                        className="px-4 py-2 rounded-lg bg-[#059669] text-white text-sm disabled:opacity-50"
                    >
                        {busy === "batches" ? "Saving…" : "Save batch maps"}
                    </button>
                </div>
                {!status.courseMap ? (
                    <p className="p-4 text-sm text-slate-500">Map the course first.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 text-left text-slate-600">
                                <tr>
                                    <th className="px-4 py-2 font-medium">Our batch</th>
                                    <th className="px-4 py-2 font-medium">Leave-portal batch</th>
                                    <th className="px-4 py-2 font-medium">On</th>
                                    <th className="px-4 py-2 font-medium">Accounts</th>
                                    <th className="px-4 py-2 font-medium">Sync</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {status.batches.map((b) => {
                                    const d = draft[b.batchId] ?? { lpBatchId: null, enabled: true };
                                    const a = b.accounts;
                                    return (
                                        <tr key={b.batchId} className={b.status === "archived" ? "opacity-60" : ""}>
                                            <td className="px-4 py-2">
                                                <div className="font-medium text-slate-900">{b.name}</div>
                                                <div className="text-xs text-slate-500">
                                                    {b.students} students{b.status === "archived" ? " · archived" : ""}
                                                </div>
                                            </td>
                                            <td className="px-4 py-2">
                                                <select
                                                    value={d.lpBatchId ?? ""}
                                                    onChange={(e) =>
                                                        setDraft((p) => ({ ...p, [b.batchId]: { ...d, lpBatchId: e.target.value ? Number(e.target.value) : null } }))
                                                    }
                                                    className="border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                                                >
                                                    <option value="">— not integrated —</option>
                                                    {lpBatches.map((lb) => (
                                                        <option key={lb.id} value={lb.id}>
                                                            {lb.name}
                                                            {lb.is_active ? "" : " (Expired)"}
                                                        </option>
                                                    ))}
                                                    {d.lpBatchId !== null && !lpBatches.some((lb) => lb.id === d.lpBatchId) && (
                                                        <option value={d.lpBatchId}>Batch #{b.map?.lpBatchNumber ?? d.lpBatchId}</option>
                                                    )}
                                                </select>
                                            </td>
                                            <td className="px-4 py-2">
                                                <input
                                                    type="checkbox"
                                                    checked={d.enabled}
                                                    disabled={d.lpBatchId === null}
                                                    onChange={(e) => setDraft((p) => ({ ...p, [b.batchId]: { ...d, enabled: e.target.checked } }))}
                                                />
                                            </td>
                                            <td className="px-4 py-2 text-xs text-slate-600 whitespace-nowrap">
                                                {(a.LINKED ?? 0) + (a.CREATED ?? 0)} ok
                                                {a.WARNING ? ` · ${a.WARNING} warn` : ""}
                                                {a.ERROR ? <span className="text-red-600"> · {a.ERROR} problems</span> : null}
                                            </td>
                                            <td className="px-4 py-2 whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    disabled={busy !== "" || !b.map?.enabled}
                                                    onClick={() => runSync(b.batchId, false)}
                                                    className="px-2.5 py-1 rounded border border-slate-300 text-xs mr-1 disabled:opacity-40"
                                                >
                                                    {busy === `preview:${b.batchId}` ? "…" : "Preview"}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busy !== "" || !b.map?.enabled}
                                                    onClick={() => runSync(b.batchId, true)}
                                                    className="px-2.5 py-1 rounded bg-slate-800 text-white text-xs disabled:opacity-40"
                                                >
                                                    {busy === `apply:${b.batchId}` ? "Syncing…" : "Sync"}
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {sync && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-semibold text-slate-800">
                            {sync.applied ? "Sync result" : "Preview"} — {batchName.get(sync.batchId) ?? ""}
                            {sync.lpBatch ? ` → ${sync.lpBatch.name}${sync.lpBatch.isActive ? "" : " (Expired)"}` : ""}
                        </h2>
                        <div className="flex flex-wrap gap-1.5 text-xs">
                            {Object.entries(sync.counts)
                                .filter(([, n]) => n > 0)
                                .map(([k, n]) => (
                                    <span key={k} className={`px-2 py-0.5 rounded ${ACTION_STYLE[k] ?? ""}`}>
                                        {ACTION_LABEL[k] ?? k}: {n}
                                    </span>
                                ))}
                            <button type="button" onClick={() => setSync(null)} className="px-2 py-0.5 rounded border border-slate-300">
                                Close
                            </button>
                        </div>
                    </div>
                    <div className="overflow-x-auto max-h-[60vh]">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 text-left text-slate-600 sticky top-0">
                                <tr>
                                    <th className="px-4 py-2 font-medium">Roll</th>
                                    <th className="px-4 py-2 font-medium">Name</th>
                                    <th className="px-4 py-2 font-medium">Mobile</th>
                                    <th className="px-4 py-2 font-medium">Action</th>
                                    <th className="px-4 py-2 font-medium">Detail</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {sync.rows.map((r) => (
                                    <tr key={r.batchStudentId}>
                                        <td className="px-4 py-2">{r.roll}</td>
                                        <td className="px-4 py-2">{r.name}</td>
                                        <td className="px-4 py-2 whitespace-nowrap">{r.mobile}</td>
                                        <td className="px-4 py-2">
                                            <span className={`px-2 py-0.5 rounded text-xs ${ACTION_STYLE[r.action] ?? ""}`}>{ACTION_LABEL[r.action] ?? r.action}</span>
                                        </td>
                                        <td className="px-4 py-2 text-xs text-slate-600">{r.detail}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-800">3. Problems &amp; warnings ({status.problems.length})</h2>
                </div>
                {status.problems.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">None.</p>
                ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                        {status.problems.map((p) => (
                            <li key={p.accountId} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="font-medium text-slate-900">
                                        {p.name} <span className="text-xs text-slate-500">({p.kind}{p.detail ? ` · ${p.detail}` : ""}{p.mobile ? ` · ${p.mobile}` : ""})</span>
                                    </div>
                                    <div className={`text-xs ${p.status === "ERROR" ? "text-red-600" : "text-amber-700"}`}>
                                        {p.status === "ERROR" ? "Problem" : `Warning (${p.status})`}: {p.lastError}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    disabled={busy !== ""}
                                    onClick={() => retry(p.accountId)}
                                    className="px-3 py-1 rounded border border-slate-300 text-xs disabled:opacity-40"
                                >
                                    {busy === `retry:${p.accountId}` ? "…" : "Retry"}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
