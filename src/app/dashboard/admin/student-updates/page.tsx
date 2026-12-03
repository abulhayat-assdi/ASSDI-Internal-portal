"use client";

import { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import {
    getAllUpdateRequests,
    approveUpdateRequests,
    rejectUpdateRequests,
    StudentUpdateRequest,
    BulkReviewResult,
} from "@/services/studentUpdateService";
import { FIELD_LABELS, StudentEditableField } from "@/lib/studentProfileFields";
import { currentlyDoingLabel } from "@/lib/currentlyDoing";

type Filter = "all" | "pending" | "approved" | "rejected";

const statusBadge = (status: string) => {
    const styles: Record<string, string> = {
        pending: "bg-yellow-50 text-yellow-700 border-yellow-200",
        approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
        rejected: "bg-red-50 text-red-700 border-red-200",
    };
    return (
        <span className={`px-3 py-1 rounded-full text-xs font-bold border uppercase tracking-wide ${styles[status] || styles.pending}`}>
            {status}
        </span>
    );
};

const fieldLabel = (f: string) => FIELD_LABELS[f as StudentEditableField] ?? f.replace(/([A-Z])/g, " $1").trim();
const show = (f: string, v: unknown) => {
    if (v == null || v === "") return "—";
    return f === "currentlyDoing" ? currentlyDoingLabel(v) || String(v) : String(v);
};

export default function StudentUpdatesPage() {
    const [requests, setRequests] = useState<StudentUpdateRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [rejectNote, setRejectNote] = useState("");
    const [filter, setFilter] = useState<Filter>("pending");
    const [nameOnly, setNameOnly] = useState(false);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const fetchRequests = async () => {
        try {
            setRequests(await getAllUpdateRequests());
        } catch (e) {
            console.error("Failed to load update requests:", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchRequests(); }, []);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return requests.filter((r) => {
            if (filter !== "all" && r.status !== filter) return false;
            if (nameOnly && !("name" in (r.proposedChanges || {}))) return false;
            if (!q) return true;
            const proposedName = String(r.proposedChanges?.name ?? "");
            return [r.studentName, proposedName, r.studentRoll, r.studentBatchName].some((v) => v?.toLowerCase().includes(q));
        });
    }, [requests, filter, nameOnly, query]);

    const pendingCount = requests.filter((r) => r.status === "pending").length;
    const selectablePending = filtered.filter((r) => r.status === "pending");
    const selectedIds = selectablePending.filter((r) => selected.has(r.id)).map((r) => r.id);
    const allSelected = selectablePending.length > 0 && selectedIds.length === selectablePending.length;

    const toggle = (id: string) =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const toggleAll = () =>
        setSelected(allSelected ? new Set() : new Set(selectablePending.map((r) => r.id)));

    const report = (res: BulkReviewResult, verb: string) => {
        if (res.done) toast.success(`${res.done} request${res.done > 1 ? "s" : ""} ${verb}.`);
        const failures = res.results.filter((r) => !r.ok);
        if (failures.length) {
            toast.error(`${failures.length} failed: ${Array.from(new Set(failures.map((f) => f.error))).join("; ")}`, { duration: 6000 });
        }
    };

    const run = async (ids: string[], action: "approve" | "reject") => {
        if (!ids.length) return;
        setBusy(true);
        try {
            const res = action === "approve" ? await approveUpdateRequests(ids) : await rejectUpdateRequests(ids, rejectNote);
            report(res, action === "approve" ? "approved and updated everywhere" : "rejected");
            setSelected(new Set());
            setRejectNote("");
            await fetchRequests();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Action failed.");
        } finally {
            setBusy(false);
        }
    };

    if (loading) return (
        <div className="flex items-center justify-center p-12">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-[#059669]"></div>
        </div>
    );

    return (
        <div className="p-6 max-w-6xl mx-auto space-y-6 animate-in fade-in duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        Student Correction Requests
                        {pendingCount > 0 && (
                            <span className="px-2.5 py-0.5 bg-red-500 text-white rounded-full text-sm font-bold">{pendingCount}</span>
                        )}
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">
                        Approving updates the student&apos;s record and every place their name, roll or phone appears.
                    </p>
                </div>

                <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-xl">
                    {(["all", "pending", "approved", "rejected"] as const).map((tab) => (
                        <button
                            key={tab}
                            onClick={() => { setFilter(tab); setSelected(new Set()); }}
                            className={`px-3 py-1.5 rounded-lg text-sm font-semibold capitalize transition-all ${
                                filter === tab ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                            }`}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            {/* Toolbar */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex flex-col lg:flex-row lg:items-center gap-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 select-none">
                    <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        disabled={selectablePending.length === 0}
                        className="w-4 h-4 accent-[#059669]"
                    />
                    Select all pending ({selectablePending.length})
                </label>
                <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search name, roll or batch"
                    className="flex-1 min-w-[180px] text-sm p-2 border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:ring-1 focus:ring-[#059669]"
                />
                <label className="flex items-center gap-2 text-sm text-gray-600 select-none">
                    <input type="checkbox" checked={nameOnly} onChange={(e) => setNameOnly(e.target.checked)} className="w-4 h-4 accent-[#059669]" />
                    Name changes only
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        onClick={() => run(selectedIds, "approve")}
                        disabled={busy || selectedIds.length === 0}
                        className="px-4 py-2 bg-[#059669] text-white text-sm font-bold rounded-lg hover:bg-[#047857] disabled:opacity-50"
                    >
                        {busy ? "Working..." : `Approve selected (${selectedIds.length})`}
                    </button>
                    <input
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="Rejection note (optional)"
                        className="w-48 text-sm p-2 border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:ring-1 focus:ring-red-400"
                    />
                    <button
                        onClick={() => run(selectedIds, "reject")}
                        disabled={busy || selectedIds.length === 0}
                        className="px-4 py-2 bg-red-50 text-red-600 border border-red-200 text-sm font-bold rounded-lg hover:bg-red-100 disabled:opacity-50"
                    >
                        Reject selected
                    </button>
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="text-center p-16 bg-white rounded-2xl border border-gray-100 shadow-sm">
                    <h3 className="text-lg font-bold text-gray-900">No requests found</h3>
                    <p className="text-gray-500 text-sm mt-1">No {filter !== "all" ? filter : ""} correction requests at this time.</p>
                </div>
            ) : (
                <div className="space-y-4">
                    {filtered.map((req) => {
                        const isPending = req.status === "pending";
                        const checked = selected.has(req.id);
                        return (
                            <div
                                key={req.id}
                                className={`bg-white rounded-2xl shadow-sm border overflow-hidden transition-colors ${checked ? "border-[#059669] ring-1 ring-[#059669]" : "border-gray-100"}`}
                            >
                                <div className="px-5 py-3 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gray-50/50">
                                    <div className="flex items-center gap-3">
                                        {isPending && (
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggle(req.id)}
                                                className="w-5 h-5 accent-[#059669] cursor-pointer"
                                                aria-label={`Select ${req.studentName}`}
                                            />
                                        )}
                                        <div className="w-10 h-10 rounded-full bg-[#1e3a5f] text-white flex items-center justify-center font-bold text-lg">
                                            {req.studentName?.charAt(0).toUpperCase() || "?"}
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-gray-900">{req.studentName}</h3>
                                            <p className="text-xs text-gray-500">Batch {req.studentBatchName} · Roll {req.studentRoll}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        {"name" in (req.proposedChanges || {}) && (
                                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">NAME</span>
                                        )}
                                        {statusBadge(req.status)}
                                        <span className="text-xs text-gray-400">
                                            {req.submittedAt && new Date(req.submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                                        </span>
                                    </div>
                                </div>

                                <div className="p-5">
                                    <div className="rounded-xl overflow-hidden border border-gray-100">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="bg-gray-50 border-b border-gray-100">
                                                    <th className="text-left px-4 py-2 font-semibold text-gray-500 w-1/4">Field</th>
                                                    <th className="text-left px-4 py-2 font-semibold text-gray-500 w-[37.5%]">Current</th>
                                                    <th className="text-left px-4 py-2 font-semibold text-gray-500 w-[37.5%]">Proposed</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {Object.entries(req.proposedChanges || {}).map(([field, newValue]) => (
                                                    <tr key={field} className="border-b border-gray-50 last:border-0">
                                                        <td className="px-4 py-2 font-medium text-gray-600">{fieldLabel(field)}</td>
                                                        <td className="px-4 py-2 text-red-500 line-through break-words">{show(field, req.currentData?.[field])}</td>
                                                        <td className="px-4 py-2 text-emerald-700 font-semibold break-words">{show(field, newValue)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {req.adminNote && (
                                        <div className="mt-3 p-3 bg-red-50 rounded-lg text-sm text-red-700 border border-red-100">
                                            <span className="font-bold">Admin Note: </span>{req.adminNote}
                                        </div>
                                    )}
                                    {req.reviewedBy && (
                                        <p className="mt-2 text-xs text-gray-400">
                                            Reviewed by {req.reviewedBy}
                                            {req.reviewedAt ? ` · ${new Date(req.reviewedAt).toLocaleString("en-GB")}` : ""}
                                        </p>
                                    )}

                                    {isPending && (
                                        <div className="mt-4 flex items-center gap-3">
                                            <button
                                                onClick={() => run([req.id], "approve")}
                                                disabled={busy}
                                                className="px-5 py-2 bg-[#059669] text-white text-sm font-bold rounded-xl hover:bg-[#047857] disabled:opacity-60"
                                            >
                                                Approve &amp; Update
                                            </button>
                                            <button
                                                onClick={() => run([req.id], "reject")}
                                                disabled={busy}
                                                className="px-5 py-2 bg-red-50 text-red-600 border border-red-200 text-sm font-bold rounded-xl hover:bg-red-100 disabled:opacity-60"
                                            >
                                                Reject
                                            </button>
                                            <span className="text-xs text-gray-400">The rejection note above is sent with rejections.</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
