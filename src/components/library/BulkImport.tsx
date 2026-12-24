"use client";

import { useMemo, useRef, useState } from "react";
import { bookKey, type BulkRow, type BulkRowError } from "@/lib/library/bulk";
import { Modal } from "@/components/library/libraryUi";
import CoursePicker, { type PickableCourse } from "@/components/library/CoursePicker";

type ExistingBook = { title: string; author: string | null; totalCopies: number; isArchived: boolean };

type Parsed = { fileName: string; rows: BulkRow[]; errors: BulkRowError[] };

function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadSample(kind: "xlsx" | "csv") {
    const file = await import("@/lib/library/bulkFile");
    if (kind === "csv") {
        downloadBlob(new Blob([file.sampleCsvText()], { type: "text/csv;charset=utf-8" }), "library-books-sample.csv");
    } else {
        downloadBlob(
            new Blob([file.sampleWorkbookBytes()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
            "library-books-sample.xlsx"
        );
    }
}

async function parseFile(file: File): Promise<Parsed> {
    const { parseSpreadsheet } = await import("@/lib/library/bulkFile");
    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";
    const result = parseSpreadsheet(isCsv ? { csvText: await file.text() } : { bytes: await file.arrayBuffer() });
    return { fileName: file.name, ...result };
}

export default function BulkImport({
    books,
    courses,
    defaultCourseIds,
    onDone,
    onError,
}: {
    books: ExistingBook[];
    courses: PickableCourse[];
    defaultCourseIds: string[];
    onDone: (msg: string) => void;
    onError: (msg: string) => void;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [parsed, setParsed] = useState<Parsed | null>(null);
    const [courseIds, setCourseIds] = useState<string[]>([]);
    const [reading, setReading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");

    const onFile = async (file: File | undefined) => {
        if (inputRef.current) inputRef.current.value = "";
        if (!file) return;
        setReading(true);
        try {
            setSaveError("");
            setCourseIds(defaultCourseIds);
            setParsed(await parseFile(file));
        } catch (e) {
            onError(e instanceof Error ? e.message : "ফাইলটি পড়া যায়নি। Excel (.xlsx) বা CSV ফাইল দিন।");
        } finally {
            setReading(false);
        }
    };

    const existingByKey = useMemo(() => {
        const m = new Map<string, ExistingBook>();
        // Shelf books win over archived ones with the same name, as on the server.
        for (const b of [...books].sort((a, b) => Number(b.isArchived) - Number(a.isArchived))) m.set(bookKey(b.title, b.author), b);
        return m;
    }, [books]);

    const save = async () => {
        if (!parsed) return;
        setSaving(true);
        setSaveError("");
        try {
            const res = await fetch("/api/admin/library-central/books/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rows: parsed.rows, courseIds }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || "আপলোড করা যায়নি।");
            setParsed(null);
            onDone(`${body.created}টি নতুন বই যোগ হয়েছে, ${body.updated}টি আগের বইয়ে কপি বেড়েছে (মোট ${body.copiesAdded} কপি)।`);
        } catch (e) {
            setSaveError(e instanceof Error ? e.message : "আপলোড করা যায়নি।");
        } finally {
            setSaving(false);
        }
    };

    const newCount = parsed ? parsed.rows.filter((r) => !existingByKey.has(bookKey(r.title, r.author))).length : 0;
    const totalCopies = parsed ? parsed.rows.reduce((s, r) => s + r.copies, 0) : 0;

    return (
        <>
            <div className="flex flex-wrap items-center gap-2 mb-4 p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-sm text-slate-600 mr-auto">একসাথে অনেক বই যোগ করতে Excel বা CSV ফাইল আপলোড করুন।</span>
                <button
                    type="button"
                    onClick={() => void downloadSample("xlsx")}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium hover:bg-slate-50"
                >
                    ⬇ নমুনা ফাইল (Excel)
                </button>
                <button
                    type="button"
                    onClick={() => void downloadSample("csv")}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium hover:bg-slate-50"
                >
                    ⬇ নমুনা (CSV)
                </button>
                <input
                    ref={inputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                    className="hidden"
                    onChange={(e) => void onFile(e.target.files?.[0])}
                />
                <button
                    type="button"
                    disabled={reading}
                    onClick={() => inputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-medium disabled:opacity-60"
                >
                    {reading ? "ফাইল পড়া হচ্ছে…" : "⬆ Excel/CSV আপলোড"}
                </button>
            </div>

            {parsed && (
                <Modal open onClose={() => !saving && setParsed(null)} title={`প্রিভিউ: ${parsed.fileName}`} wide>
                    <div className="space-y-4">
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-2">
                                <div className="text-xl font-bold text-emerald-700">{newCount}</div>
                                <div className="text-xs text-slate-600">নতুন বই</div>
                            </div>
                            <div className="rounded-xl bg-sky-50 border border-sky-100 p-2">
                                <div className="text-xl font-bold text-sky-700">{parsed.rows.length - newCount}</div>
                                <div className="text-xs text-slate-600">আগের বইয়ে কপি যোগ</div>
                            </div>
                            <div className="rounded-xl bg-slate-50 border border-slate-100 p-2">
                                <div className="text-xl font-bold text-slate-800">{totalCopies}</div>
                                <div className="text-xs text-slate-600">মোট কপি</div>
                            </div>
                        </div>

                        {parsed.errors.length > 0 && (
                            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                                <div className="font-semibold mb-1">{parsed.errors.length}টি সারিতে ভুল আছে, এগুলো বাদ যাবে:</div>
                                <ul className="list-disc pl-5 space-y-0.5 max-h-32 overflow-y-auto">
                                    {parsed.errors.map((e, i) => (
                                        <li key={i}>
                                            সারি {e.line}
                                            {e.title ? ` ("${e.title}")` : ""}: {e.error}
                                        </li>
                                    ))}
                                </ul>
                                <div className="text-xs mt-1">চাইলে ফাইল ঠিক করে আবার আপলোড করুন।</div>
                            </div>
                        )}

                        {parsed.rows.length > 0 && (
                            <div className="overflow-x-auto max-h-[45vh] overflow-y-auto border border-slate-100 rounded-xl">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 sticky top-0">
                                        <tr className="text-left text-slate-500">
                                            <th className="py-2 px-3">সারি</th>
                                            <th className="py-2 px-3">বই</th>
                                            <th className="py-2 px-3">ক্যাটাগরি</th>
                                            <th className="py-2 px-3 text-right">কপি</th>
                                            <th className="py-2 px-3">কী হবে</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {parsed.rows.map((r) => {
                                            const match = existingByKey.get(bookKey(r.title, r.author));
                                            return (
                                                <tr key={`${r.line}-${r.title}`} className="border-t border-slate-50 align-top">
                                                    <td className="py-1.5 px-3 text-slate-400">{r.line}</td>
                                                    <td className="py-1.5 px-3">
                                                        <div className="font-medium text-slate-800">{r.title}</div>
                                                        {r.author && <div className="text-xs text-slate-500">{r.author}</div>}
                                                    </td>
                                                    <td className="py-1.5 px-3 text-slate-600">{r.category || "—"}</td>
                                                    <td className="py-1.5 px-3 text-right font-semibold">{r.copies}</td>
                                                    <td className="py-1.5 px-3 text-xs whitespace-nowrap">
                                                        {match ? (
                                                            <span className="text-sky-700">
                                                                আগের {match.totalCopies} + {r.copies} = {match.totalCopies + r.copies} কপি
                                                                {match.isArchived ? " (archive থেকে ফিরবে)" : ""}
                                                            </span>
                                                        ) : (
                                                            <span className="text-emerald-700">নতুন বই</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <CoursePicker courses={courses} value={courseIds} onChange={setCourseIds} />

                        {saveError && <div className="p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">{saveError}</div>}

                        <div className="flex gap-2 justify-end">
                            <button type="button" disabled={saving} onClick={() => setParsed(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">
                                বাদ দিন
                            </button>
                            <button
                                type="button"
                                disabled={saving || parsed.rows.length === 0}
                                onClick={() => void save()}
                                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-60"
                            >
                                {saving ? "যোগ হচ্ছে…" : `${parsed.rows.length}টি বই সেভ করুন`}
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
        </>
    );
}
