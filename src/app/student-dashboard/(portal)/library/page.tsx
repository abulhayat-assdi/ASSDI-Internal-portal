"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, isOverdue, MAX_START_AHEAD_DAYS, statusLabel } from "@/lib/library/rules";
import { BookCover, DueText, Modal, StatusBadge, formatDate, formatDateTime, inputClass } from "@/components/library/libraryUi";

type Holder = { roll: string; name: string; batchName: string; courseName: string | null; status: string; dueDate: string };

type Book = {
    id: string;
    title: string;
    author: string | null;
    category: string | null;
    description: string | null;
    coverUrl: string | null;
    total: number;
    out: number;
    available: number;
    holders: Holder[];
};

type Extension = {
    id: string;
    previousDueDate: string;
    requestedDueDate: string;
    reason: string | null;
    status: string;
    reviewNote: string | null;
    requestedAt: string;
    decidedAt: string | null;
};

type Loan = {
    id: string;
    bookId: string;
    startDate: string;
    dueDate: string;
    status: string;
    requestNote: string | null;
    reviewNote: string | null;
    requestedAt: string;
    decidedAt: string | null;
    issuedAt: string | null;
    returnedAt: string | null;
    closedAt: string | null;
    book: { title: string; author: string | null; coverUrl: string | null };
    extensions: Extension[];
};

type LibraryData = {
    today: string;
    maxLoanDays: number;
    me: { name: string; roll: string; batchName: string; canBorrow: boolean; blockedReason: string | null };
    books: Book[];
    currentLoan: Loan | null;
    history: Loan[];
};

async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/student/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "কিছু একটা ভুল হয়েছে।");
    return data;
}

export default function StudentLibraryPage() {
    const [data, setData] = useState<LibraryData | null>(null);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("ALL");
    const [onlyAvailable, setOnlyAvailable] = useState(false);
    const [selected, setSelected] = useState<Book | null>(null);
    const [flash, setFlash] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/student/library", { cache: "no-store" });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || "লাইব্রেরি লোড করা যায়নি।");
            setData(body);
            setLoadError("");
        } catch (e) {
            setLoadError(e instanceof Error ? e.message : "লাইব্রেরি লোড করা যায়নি।");
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const categories = useMemo(() => {
        const set = new Set<string>();
        data?.books.forEach((b) => b.category && set.add(b.category));
        return [...set].sort();
    }, [data]);

    const visibleBooks = useMemo(() => {
        if (!data) return [];
        const q = search.trim().toLowerCase();
        return data.books.filter((b) => {
            if (category !== "ALL" && b.category !== category) return false;
            if (onlyAvailable && b.available === 0) return false;
            if (!q) return true;
            return [b.title, b.author, b.category].some((v) => v?.toLowerCase().includes(q));
        });
    }, [data, search, category, onlyAvailable]);

    const showFlash = (kind: "ok" | "error", text: string) => {
        setFlash({ kind, text });
        window.setTimeout(() => setFlash(null), 6000);
    };

    if (loadError && !data) {
        return (
            <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-100 p-8 text-center">
                <div className="text-4xl mb-3">📚</div>
                <p className="text-slate-700 font-medium">{loadError}</p>
                <button onClick={() => void load()} className="mt-4 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium">
                    আবার চেষ্টা করুন
                </button>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="flex justify-center items-center h-[60vh]">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-600" />
            </div>
        );
    }

    const current = data.currentLoan;

    return (
        <div className="max-w-6xl mx-auto space-y-5 md:space-y-6">
            {/* Header */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
                <h1 className="text-2xl font-bold text-slate-800">📖 বই লাইব্রেরি</h1>
                <p className="text-slate-500 text-sm mt-1">
                    পছন্দের বইয়ে ক্লিক করে তারিখ বেছে রিকোয়েস্ট পাঠান। অ্যাপ্রুভ হলে লাইব্রেরি থেকে বই নিয়ে যাবেন।
                    একবারে একটাই বই, সর্বোচ্চ <strong>{data.maxLoanDays} দিন</strong>।
                </p>
            </div>

            {flash && (
                <div
                    className={`p-3 rounded-xl border text-sm ${
                        flash.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-700"
                    }`}
                    role="status"
                >
                    {flash.text}
                </div>
            )}

            {!data.me.canBorrow && data.me.blockedReason && (
                <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-amber-800 text-sm">🔒 {data.me.blockedReason}</div>
            )}

            {current && (
                <CurrentLoanCard
                    loan={current}
                    today={data.today}
                    maxLoanDays={data.maxLoanDays}
                    onChanged={async (msg) => {
                        showFlash("ok", msg);
                        await load();
                    }}
                    onError={(msg) => showFlash("error", msg)}
                />
            )}

            {/* Catalogue */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-5">
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="বইয়ের নাম, লেখক বা ক্যাটাগরি খুঁজুন…"
                        className={`${inputClass} sm:flex-1`}
                    />
                    {categories.length > 0 && (
                        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} sm:w-48`}>
                            <option value="ALL">সব ক্যাটাগরি</option>
                            {categories.map((c) => (
                                <option key={c} value={c}>
                                    {c}
                                </option>
                            ))}
                        </select>
                    )}
                    <label className="flex items-center gap-2 text-sm text-slate-600 whitespace-nowrap">
                        <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                        শুধু অ্যাভেলেবল
                    </label>
                </div>

                {data.books.length === 0 ? (
                    <Empty icon="📚" title="এখনো কোনো বই যোগ করা হয়নি" text="লাইব্রেরিতে বই যোগ হলে এখানে দেখতে পাবেন।" />
                ) : visibleBooks.length === 0 ? (
                    <Empty icon="🔍" title="কোনো বই মেলেনি" text="অন্য নাম দিয়ে খুঁজে দেখুন।" />
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                        {visibleBooks.map((book) => (
                            <button
                                key={book.id}
                                type="button"
                                onClick={() => setSelected(book)}
                                className="group text-left rounded-xl border border-slate-100 bg-slate-50 hover:bg-white hover:shadow-md hover:border-emerald-200 transition overflow-hidden flex flex-col focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                                <BookCover title={book.title} coverUrl={book.coverUrl} className="w-full aspect-[3/4]" />
                                <div className="p-2.5 sm:p-3 flex-1 flex flex-col gap-1">
                                    <div className="font-semibold text-slate-800 text-sm leading-snug line-clamp-2">{book.title}</div>
                                    {book.author && <div className="text-xs text-slate-500 truncate">{book.author}</div>}
                                    <div className="mt-auto pt-1.5">
                                        {book.available > 0 ? (
                                            <span className="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                                {book.available}/{book.total} কপি অ্যাভেলেবল
                                            </span>
                                        ) : (
                                            <span className="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                                এখন নেই
                                            </span>
                                        )}
                                        {book.available === 0 && book.holders[0] && (
                                            <div className="text-[11px] text-slate-500 mt-1 leading-snug">
                                                রোল {book.holders[0].roll}-এর কাছে
                                                {book.holders.length > 1 ? ` (+${book.holders.length - 1})` : ""}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <HistorySection history={data.history.filter((l) => l.id !== current?.id)} />

            <BookModal
                book={selected}
                data={data}
                onClose={() => setSelected(null)}
                onRequested={async () => {
                    setSelected(null);
                    showFlash("ok", "রিকোয়েস্ট পাঠানো হয়েছে। অ্যাপ্রুভ হলে আপনাকে জানানো হবে।");
                    await load();
                }}
                onError={async (msg) => {
                    showFlash("error", msg);
                    await load();
                }}
            />
        </div>
    );
}

function Empty({ icon, title, text }: { icon: string; title: string; text: string }) {
    return (
        <div className="text-center py-12 bg-slate-50 rounded-xl border border-slate-100 border-dashed">
            <div className="text-4xl mb-3">{icon}</div>
            <h3 className="text-slate-700 font-medium mb-1">{title}</h3>
            <p className="text-slate-500 text-sm">{text}</p>
        </div>
    );
}

function holderLine(h: Holder) {
    if (h.status === "PENDING") return "আবেদন অপেক্ষমাণ";
    if (h.status === "APPROVED") return `অ্যাপ্রুভড, ফেরত ${formatDate(h.dueDate)}`;
    return `ফেরত দেওয়ার কথা ${formatDate(h.dueDate)}`;
}

function BookModal({
    book,
    data,
    onClose,
    onRequested,
    onError,
}: {
    book: Book | null;
    data: LibraryData;
    onClose: () => void;
    onRequested: () => void;
    onError: (msg: string) => void;
}) {
    const [startDate, setStartDate] = useState(data.today);
    const [dueDate, setDueDate] = useState(addDays(data.today, Math.min(7, data.maxLoanDays)));
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (book) {
            setStartDate(data.today);
            setDueDate(addDays(data.today, Math.min(7, data.maxLoanDays)));
            setNote("");
            setError("");
        }
    }, [book, data.today, data.maxLoanDays]);

    if (!book) return null;

    const maxStart = addDays(data.today, MAX_START_AHEAD_DAYS);
    const maxDue = addDays(startDate || data.today, data.maxLoanDays);
    const hasActive = Boolean(data.currentLoan);
    const blocked = !data.me.canBorrow ? data.me.blockedReason : hasActive ? "আপনার একটা বই/রিকোয়েস্ট এখনো সক্রিয় আছে। একবারে একটাই বই নেওয়া যায়।" : null;

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setSubmitting(true);
        try {
            await post({ action: "request", bookId: book.id, startDate, dueDate, note });
            onRequested();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "রিকোয়েস্ট পাঠানো যায়নি।";
            setError(msg);
            if (msg.includes("অ্যাভেলেবল")) onError(msg);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal open onClose={onClose} title={book.title} wide>
            <div className="flex flex-col sm:flex-row gap-5">
                <BookCover title={book.title} coverUrl={book.coverUrl} className="w-36 sm:w-44 aspect-[3/4] rounded-xl shadow mx-auto sm:mx-0 shrink-0" />
                <div className="flex-1 min-w-0 space-y-3">
                    <div>
                        <h3 className="text-lg font-bold text-slate-800 leading-snug">{book.title}</h3>
                        {book.author && <p className="text-sm text-slate-500">লেখক: {book.author}</p>}
                        {book.category && (
                            <span className="inline-block mt-1 text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{book.category}</span>
                        )}
                    </div>
                    {book.description && <p className="text-sm text-slate-600 whitespace-pre-wrap">{book.description}</p>}
                    <div className="text-sm">
                        মোট কপি: <strong>{book.total}</strong> · অ্যাভেলেবল:{" "}
                        <strong className={book.available > 0 ? "text-emerald-700" : "text-red-600"}>{book.available}</strong>
                    </div>

                    {book.available === 0 ? (
                        <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-sm text-red-800 space-y-1">
                            <div className="font-semibold">এই বইয়ের সব কপি এখন অন্যদের কাছে:</div>
                            {book.holders.map((h, i) => (
                                <div key={i}>
                                    রোল <strong>{h.roll}</strong> ({h.name}
                                    {h.batchName ? `, ${h.batchName}` : ""}
                                    {h.courseName ? `, ${h.courseName}` : ""}) — {holderLine(h)}
                                </div>
                            ))}
                            <div className="text-xs text-red-700 pt-1">ফেরত এলে আবার রিকোয়েস্ট পাঠাতে পারবেন।</div>
                        </div>
                    ) : blocked ? (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">{blocked}</div>
                    ) : (
                        <form onSubmit={submit} className="space-y-3 pt-1">
                            {error && <div className="p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">{error}</div>}
                            <div className="grid grid-cols-2 gap-3">
                                <label className="block">
                                    <span className="block text-sm font-medium text-slate-700 mb-1">কবে থেকে</span>
                                    <input
                                        type="date"
                                        value={startDate}
                                        min={data.today}
                                        max={maxStart}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className={inputClass}
                                        required
                                    />
                                </label>
                                <label className="block">
                                    <span className="block text-sm font-medium text-slate-700 mb-1">কবে পর্যন্ত (ফেরত)</span>
                                    <input
                                        type="date"
                                        value={dueDate}
                                        min={startDate || data.today}
                                        max={maxDue}
                                        onChange={(e) => setDueDate(e.target.value)}
                                        className={inputClass}
                                        required
                                    />
                                </label>
                            </div>
                            <p className="text-xs text-slate-500">
                                সর্বোচ্চ {data.maxLoanDays} দিনের জন্য নেওয়া যাবে। ফেরতের শেষ তারিখ: <strong>{formatDate(dueDate)}</strong>
                            </p>
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1">
                                    মন্তব্য <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
                                </span>
                                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className={inputClass} />
                            </label>
                            <button
                                type="submit"
                                disabled={submitting}
                                className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg transition-colors disabled:opacity-60 text-sm"
                            >
                                {submitting ? "পাঠানো হচ্ছে…" : "রিকোয়েস্ট পাঠান"}
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </Modal>
    );
}

function CurrentLoanCard({
    loan,
    today,
    maxLoanDays,
    onChanged,
    onError,
}: {
    loan: Loan;
    today: string;
    maxLoanDays: number;
    onChanged: (msg: string) => void;
    onError: (msg: string) => void;
}) {
    const [busy, setBusy] = useState(false);
    const [showExtend, setShowExtend] = useState(false);
    const [newDue, setNewDue] = useState(addDays(loan.dueDate < today ? today : loan.dueDate, 3));
    const [reason, setReason] = useState("");
    const overdue = isOverdue(loan, today);
    const pendingExt = loan.extensions.find((e) => e.status === "PENDING");
    const lastDecidedExt = loan.extensions.find((e) => e.status === "APPROVED" || e.status === "REJECTED");

    const run = async (body: Record<string, unknown>, okMsg: string) => {
        setBusy(true);
        try {
            await post(body);
            onChanged(okMsg);
            setShowExtend(false);
        } catch (e) {
            onError(e instanceof Error ? e.message : "কাজটি করা যায়নি।");
        } finally {
            setBusy(false);
        }
    };

    const hint =
        loan.status === "PENDING"
            ? "আপনার রিকোয়েস্ট অ্যাডমিনের অ্যাপ্রুভালের অপেক্ষায় আছে।"
            : loan.status === "APPROVED"
              ? `রিকোয়েস্ট অ্যাপ্রুভ হয়েছে! ${formatDate(loan.startDate)} তারিখে লাইব্রেরি থেকে বইটি নিয়ে যান।`
              : overdue
                ? "ফেরতের সময় পেরিয়ে গেছে, দ্রুত বইটি ফেরত দিন অথবা মেয়াদ বাড়ানোর আবেদন করুন।"
                : "বইটি আপনার কাছে আছে। সময়মতো ফেরত দিন।";

    return (
        <div
            className={`rounded-2xl shadow-sm border p-4 sm:p-6 ${
                overdue ? "bg-red-50 border-red-200" : loan.status === "APPROVED" ? "bg-sky-50 border-sky-200" : "bg-white border-slate-100"
            }`}
        >
            <h2 className="text-lg font-semibold text-slate-800 mb-4">আমার বই</h2>
            <div className="flex gap-4">
                <BookCover title={loan.book.title} coverUrl={loan.book.coverUrl} className="w-20 sm:w-24 aspect-[3/4] rounded-lg shrink-0" />
                <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <div className="font-semibold text-slate-800 leading-snug">{loan.book.title}</div>
                            {loan.book.author && <div className="text-xs text-slate-500">{loan.book.author}</div>}
                        </div>
                        <StatusBadge status={loan.status} overdue={overdue} />
                    </div>
                    <div className="text-sm text-slate-600">
                        {formatDate(loan.startDate)} → {formatDate(loan.dueDate)}
                        {loan.status === "BORROWED" && (
                            <>
                                {" · "}
                                <DueText dueDate={loan.dueDate} today={today} />
                            </>
                        )}
                    </div>
                    <p className="text-sm text-slate-700">{hint}</p>
                    {loan.reviewNote && (
                        <div className="text-sm bg-white/70 text-slate-700 p-2 rounded-lg border border-slate-200">
                            <strong>অ্যাডমিনের মন্তব্য:</strong> {loan.reviewNote}
                        </div>
                    )}
                    {pendingExt && (
                        <div className="text-sm bg-amber-50 text-amber-800 p-2 rounded-lg border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <span>
                                মেয়াদ বাড়ানোর আবেদন ({formatDate(pendingExt.requestedDueDate)} পর্যন্ত) অপেক্ষমাণ।
                            </span>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => run({ action: "cancel_extension", extensionId: pendingExt.id }, "মেয়াদ বাড়ানোর আবেদন বাতিল করা হয়েছে।")}
                                className="text-xs font-medium text-amber-900 underline"
                            >
                                আবেদন বাতিল
                            </button>
                        </div>
                    )}
                    {!pendingExt && lastDecidedExt && (
                        <div
                            className={`text-sm p-2 rounded-lg border ${
                                lastDecidedExt.status === "APPROVED" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"
                            }`}
                        >
                            {lastDecidedExt.status === "APPROVED"
                                ? `মেয়াদ বাড়ানো হয়েছে, নতুন তারিখ ${formatDate(lastDecidedExt.requestedDueDate)}।`
                                : "মেয়াদ বাড়ানোর শেষ আবেদনটি মঞ্জুর হয়নি।"}
                            {lastDecidedExt.reviewNote ? ` মন্তব্য: ${lastDecidedExt.reviewNote}` : ""}
                        </div>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap gap-2 mt-4">
                {(loan.status === "PENDING" || loan.status === "APPROVED") && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                            if (window.confirm("রিকোয়েস্টটি বাতিল করবেন?")) void run({ action: "cancel", loanId: loan.id }, "রিকোয়েস্ট বাতিল করা হয়েছে।");
                        }}
                        className="px-4 py-2 rounded-lg border border-red-200 text-red-700 bg-white hover:bg-red-50 text-sm font-medium disabled:opacity-60"
                    >
                        রিকোয়েস্ট বাতিল করুন
                    </button>
                )}
                {loan.status === "BORROWED" && !pendingExt && !showExtend && (
                    <button
                        type="button"
                        onClick={() => setShowExtend(true)}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
                    >
                        মেয়াদ বাড়ানোর আবেদন
                    </button>
                )}
            </div>

            {showExtend && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void run({ action: "extend", loanId: loan.id, requestedDueDate: newDue, reason }, "মেয়াদ বাড়ানোর আবেদন পাঠানো হয়েছে।");
                    }}
                    className="mt-4 p-3 sm:p-4 rounded-xl bg-white border border-slate-200 space-y-3"
                >
                    <label className="block">
                        <span className="block text-sm font-medium text-slate-700 mb-1">নতুন ফেরতের তারিখ</span>
                        <input
                            type="date"
                            value={newDue}
                            min={addDays(loan.dueDate < today ? today : loan.dueDate, 1)}
                            max={addDays(today, maxLoanDays)}
                            onChange={(e) => setNewDue(e.target.value)}
                            className={inputClass}
                            required
                        />
                    </label>
                    <label className="block">
                        <span className="block text-sm font-medium text-slate-700 mb-1">
                            কারণ <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
                        </span>
                        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className={inputClass} />
                    </label>
                    <div className="flex gap-2">
                        <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium disabled:opacity-60">
                            আবেদন পাঠান
                        </button>
                        <button type="button" onClick={() => setShowExtend(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">
                            বাদ দিন
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}

function HistorySection({ history }: { history: Loan[] }) {
    const [open, setOpen] = useState(false);
    if (history.length === 0) return null;
    const taken = history.filter((l) => ["RETURNED", "LOST", "DAMAGED", "BORROWED"].includes(l.status)).length;
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
            <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
                <h2 className="text-lg font-semibold text-slate-800">
                    আমার আগের বই <span className="text-sm font-normal text-slate-500">(মোট {taken}টি বই নিয়েছেন)</span>
                </h2>
                <span className="text-slate-400 text-sm">{open ? "▲" : "▼"}</span>
            </button>
            {open && (
                <div className="mt-4 divide-y divide-slate-100">
                    {history.map((l) => (
                        <div key={l.id} className="py-3 flex items-start gap-3">
                            <BookCover title={l.book.title} coverUrl={l.book.coverUrl} className="w-10 aspect-[3/4] rounded shrink-0" />
                            <div className="flex-1 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="font-medium text-slate-800 text-sm truncate">{l.book.title}</div>
                                    <StatusBadge status={l.status} label={l.status === "BORROWED" ? statusLabel(l.status) : undefined} />
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                    {formatDate(l.startDate)} → {formatDate(l.dueDate)}
                                    {l.returnedAt ? ` · ফেরত ${formatDateTime(l.returnedAt)}` : ""}
                                </div>
                                {l.reviewNote && <div className="text-xs text-slate-600 mt-1">মন্তব্য: {l.reviewNote}</div>}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
