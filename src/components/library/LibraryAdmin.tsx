"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isOverdue, statusLabel, LOAN_STATUSES } from "@/lib/library/rules";
import { BookCover, DueText, Modal, StatusBadge, formatDate, formatDateTime, inputClass } from "@/components/library/libraryUi";
import BulkImport from "@/components/library/BulkImport";
import CoursePicker from "@/components/library/CoursePicker";

type Book = {
    id: string;
    title: string;
    author: string | null;
    category: string | null;
    description: string | null;
    coverUrl: string | null;
    totalCopies: number;
    isArchived: boolean;
    total: number;
    out: number;
    available: number;
    /** Copies held in the other courses that share this book. */
    outElsewhere: number;
    timesBorrowed: number;
    courseIds: string[];
};

type CourseInfo = {
    id: string;
    name: string;
    active: boolean;
    enabled: boolean;
    emailEnabled: boolean;
    maxLoanDays: number;
};

type Extension = {
    id: string;
    loanId: string;
    previousDueDate: string;
    requestedDueDate: string;
    reason: string | null;
    status: string;
    reviewNote: string | null;
    requestedAt: string;
    decidedAt: string | null;
    decidedByName: string | null;
};

type Loan = {
    id: string;
    bookId: string;
    studentUid: string;
    studentName: string;
    studentRoll: string;
    studentBatchName: string;
    startDate: string;
    dueDate: string;
    status: string;
    requestNote: string | null;
    reviewNote: string | null;
    requestedAt: string;
    decidedAt: string | null;
    decidedByName: string | null;
    issuedAt: string | null;
    issuedByName: string | null;
    returnedAt: string | null;
    returnedByName: string | null;
    closedAt: string | null;
    closedByName: string | null;
    book: { title: string; author: string | null; coverUrl?: string | null };
    course: { id: string; name: string };
    extensions: Extension[];
};

type PendingExtension = Extension & { loan: Loan & { book: { title: string } } };

type Overview = {
    today: string;
    books: Book[];
    activeLoans: Loan[];
    pendingExtensions: PendingExtension[];
    /** The page's own course, or every course on the central page. */
    courses: CourseInfo[];
};

/**
 * "course": one course's requests and returns; its books are read-only.
 * "central": every course's, plus adding and editing the shared books.
 */
type Scope = "course" | "central";
const ScopeContext = createContext<Scope>("course");
const API_BASE: Record<Scope, string> = { course: "/api/admin/library", central: "/api/admin/library-central" };
function useScope() {
    const scope = useContext(ScopeContext);
    return { central: scope === "central", base: API_BASE[scope] };
}

type Tab = "requests" | "out" | "books" | "history" | "settings";

type ActionKind = "approve" | "reject" | "issue" | "return" | "cancel" | "lost" | "damaged" | "set_due";

const ACTION_TEXT: Record<ActionKind, { title: string; button: string; tone: string; noteLabel?: string; help?: string }> = {
    approve: { title: "রিকোয়েস্ট অ্যাপ্রুভ করুন", button: "অ্যাপ্রুভ", tone: "bg-emerald-600 hover:bg-emerald-700", noteLabel: "মন্তব্য (ঐচ্ছিক)", help: "স্টুডেন্ট এসে বই নিয়ে গেলে \"বাইরে আছে\" ট্যাব থেকে \"বই দিয়েছি\" চাপবেন।" },
    reject: { title: "রিকোয়েস্ট রিজেক্ট করুন", button: "রিজেক্ট", tone: "bg-red-600 hover:bg-red-700", noteLabel: "কারণ (স্টুডেন্ট দেখতে পাবে)" },
    issue: { title: "বই স্টুডেন্টকে দিয়েছি", button: "বই দিয়েছি", tone: "bg-emerald-600 hover:bg-emerald-700", noteLabel: "মন্তব্য (ঐচ্ছিক)", help: "দরকার হলে ফেরতের তারিখ এখানেই বদলে দিতে পারেন।" },
    return: { title: "বই ফেরত পেয়েছি", button: "✔ বই পেয়েছি", tone: "bg-emerald-600 hover:bg-emerald-700", noteLabel: "মন্তব্য (ঐচ্ছিক)", help: "সেভ করলে কপিটি আবার অ্যাভেলেবল হয়ে যাবে।" },
    cancel: { title: "রিকোয়েস্ট বাতিল (বই নিতে আসেনি)", button: "বাতিল করুন", tone: "bg-slate-700 hover:bg-slate-800", noteLabel: "কারণ (ঐচ্ছিক)", help: "কপিটি আবার অ্যাভেলেবল হয়ে যাবে।" },
    lost: { title: "বই হারানো হিসেবে চিহ্নিত করুন", button: "হারানো", tone: "bg-red-600 hover:bg-red-700", noteLabel: "নোট", help: "এই বইয়ের মোট কপি থেকে ১টি কমে যাবে।" },
    damaged: { title: "বই নষ্ট হিসেবে চিহ্নিত করুন", button: "নষ্ট", tone: "bg-orange-600 hover:bg-orange-700", noteLabel: "নোট", help: "বইটি ফেরত এসেছে কিন্তু ব্যবহারযোগ্য নয়: মোট কপি থেকে ১টি কমে যাবে।" },
    set_due: { title: "ফেরতের তারিখ বদলান", button: "সেভ করুন", tone: "bg-emerald-600 hover:bg-emerald-700" },
};

async function api(url: string, method: string, body?: unknown) {
    const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "কিছু একটা ভুল হয়েছে।");
    return data;
}

export default function LibraryAdmin({ scope }: { scope: Scope }) {
    const central = scope === "central";
    const base = API_BASE[scope];
    const [courseId, setCourseId] = useState("");
    const [data, setData] = useState<Overview | null>(null);
    const [loadError, setLoadError] = useState("");
    const [tab, setTab] = useState<Tab>("requests");
    const [flash, setFlash] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
    const [action, setAction] = useState<{ kind: ActionKind; loan: Loan } | null>(null);

    const load = useCallback(async () => {
        try {
            setData(await api(base, "GET"));
            setLoadError("");
        } catch (e) {
            setLoadError(e instanceof Error ? e.message : "লোড করা যায়নি।");
        }
    }, [base]);

    useEffect(() => {
        void load();
    }, [load]);

    const showFlash = (kind: "ok" | "error", text: string) => {
        setFlash({ kind, text });
        window.setTimeout(() => setFlash(null), 6000);
    };

    // The central page can be narrowed to one course; that filters loans, never the copy counts.
    const loans = useMemo(() => data?.activeLoans.filter((l) => !courseId || l.course.id === courseId) ?? [], [data, courseId]);
    const extensions = useMemo(() => data?.pendingExtensions.filter((e) => !courseId || e.loan.course.id === courseId) ?? [], [data, courseId]);
    const pendingLoans = useMemo(() => loans.filter((l) => l.status === "PENDING"), [loans]);
    const outLoans = useMemo(() => loans.filter((l) => l.status !== "PENDING"), [loans]);
    const overdueCount = useMemo(() => (data ? outLoans.filter((l) => isOverdue(l, data.today)).length : 0), [data, outLoans]);

    if (loadError && !data) {
        return <div className="max-w-3xl mx-auto bg-white rounded-2xl border p-8 text-center text-slate-700">{loadError}</div>;
    }
    if (!data) {
        return (
            <div className="flex justify-center items-center h-[60vh]">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-600" />
            </div>
        );
    }

    const activeBooks = data.books.filter((b) => !b.isArchived && (!courseId || b.courseIds.includes(courseId)));
    const stats = [
        { label: "বইয়ের টাইটেল", value: activeBooks.length },
        { label: "মোট কপি", value: activeBooks.reduce((s, b) => s + b.total, 0) },
        { label: "এখন অ্যাভেলেবল", value: activeBooks.reduce((s, b) => s + b.available, 0) },
        { label: "স্টুডেন্টের কাছে", value: outLoans.filter((l) => l.status === "BORROWED").length },
        { label: "ওভারডিউ", value: overdueCount, danger: overdueCount > 0 },
    ];

    const tabs: { key: Tab; label: string; badge?: number }[] = [
        { key: "requests", label: "রিকোয়েস্ট", badge: pendingLoans.length + extensions.length },
        { key: "out", label: "বাইরে আছে", badge: outLoans.length },
        { key: "books", label: "বই" },
        { key: "history", label: "ইতিহাস" },
        { key: "settings", label: "সেটিংস" },
    ];

    return (
        <ScopeContext.Provider value={scope}>
        <div className="max-w-7xl mx-auto space-y-5">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="flex-1">
                        <h1 className="text-2xl font-bold text-slate-800">📚 {central ? "Central Library" : "Book Library"}</h1>
                        <p className="text-slate-500 text-sm mt-1">
                            {central
                                ? "সব কোর্সের বই এক জায়গা থেকে যোগ ও এডিট করুন। কপির হিসাব একটাই: এক কোর্সে কেউ বই নিলে সব কোর্সে কমে।"
                                : "রিকোয়েস্ট অ্যাপ্রুভ করুন, কোন বই কার কাছে আছে দেখুন আর ফেরত এলে টিক দিন।"}
                        </p>
                    </div>
                    {central && (
                        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="কোর্স" className={`${inputClass} sm:w-64 shrink-0`}>
                            <option value="">সব কোর্স</option>
                            {data.courses.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
                {!central && !data.courses[0]?.enabled && (
                    <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
                        স্টুডেন্টদের জন্য লাইব্রেরি এখনো চালু হয়নি। চালু করতে Super Admin → কোর্সের Features থেকে &quot;Book Library&quot; অন করুন।
                    </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3 mt-4">
                    {stats.map((s) => (
                        <div key={s.label} className={`rounded-xl border p-3 ${s.danger ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-100"}`}>
                            <div className={`text-2xl font-bold ${s.danger ? "text-red-600" : "text-slate-800"}`}>{s.value}</div>
                            <div className="text-xs text-slate-500">{s.label}</div>
                        </div>
                    ))}
                </div>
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

            <div className="flex gap-1 overflow-x-auto bg-white rounded-xl border border-slate-100 p-1">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        onClick={() => setTab(t.key)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap flex items-center gap-2 ${
                            tab === t.key ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-100"
                        }`}
                    >
                        {t.label}
                        {t.badge ? (
                            <span className={`text-xs px-1.5 rounded-full ${tab === t.key ? "bg-white/25" : "bg-red-500 text-white"}`}>{t.badge}</span>
                        ) : null}
                    </button>
                ))}
            </div>

            {tab === "requests" && (
                <RequestsTab
                    extensions={extensions}
                    pendingLoans={pendingLoans}
                    onAction={(kind, loan) => setAction({ kind, loan })}
                    onChanged={async (msg) => {
                        showFlash("ok", msg);
                        await load();
                    }}
                    onError={(msg) => showFlash("error", msg)}
                />
            )}
            {tab === "out" && <OutTab today={data.today} loans={outLoans} onAction={(kind, loan) => setAction({ kind, loan })} />}
            {tab === "books" && (
                <BooksTab
                    books={data.books}
                    courses={data.courses}
                    courseId={courseId}
                    onChanged={async (msg) => {
                        showFlash("ok", msg);
                        await load();
                    }}
                    onError={(msg) => showFlash("error", msg)}
                />
            )}
            {tab === "history" && <HistoryTab courseId={courseId} />}
            {tab === "settings" && (
                <div className="grid gap-4 xl:grid-cols-2 items-start">
                    {data.courses
                        .filter((c) => (courseId ? c.id === courseId : c.active || !central))
                        .map((c) => (
                            <SettingsTab
                                key={c.id}
                                course={c}
                                missing={central ? data.books.filter((b) => !b.isArchived && !b.courseIds.includes(c.id)).length : 0}
                                onSaved={async (msg) => {
                                    showFlash("ok", msg);
                                    await load();
                                }}
                                onError={(msg) => showFlash("error", msg)}
                            />
                        ))}
                </div>
            )}

            {action && (
                <ActionDialog
                    kind={action.kind}
                    loan={action.loan}
                    today={data.today}
                    onClose={() => setAction(null)}
                    onDone={async (msg) => {
                        setAction(null);
                        showFlash("ok", msg);
                        await load();
                    }}
                />
            )}
        </div>
        </ScopeContext.Provider>
    );
}

// ------------------------------------------------------------------ pieces

function CourseTag({ name }: { name: string }) {
    return <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-medium">{name}</span>;
}

function StudentLine({ loan }: { loan: Loan }) {
    const { central } = useScope();
    return (
        <div className="text-sm text-slate-700">
            <strong>রোল {loan.studentRoll}</strong> · {loan.studentName}
            {loan.studentBatchName && <span className="text-slate-500"> · {loan.studentBatchName}</span>}
            {central && (
                <>
                    {" "}
                    <CourseTag name={loan.course.name} />
                </>
            )}
        </div>
    );
}

function Btn({ children, onClick, tone = "neutral", disabled }: { children: React.ReactNode; onClick: () => void; tone?: "primary" | "danger" | "neutral"; disabled?: boolean }) {
    const cls =
        tone === "primary"
            ? "bg-emerald-600 hover:bg-emerald-700 text-white"
            : tone === "danger"
              ? "bg-white border border-red-200 text-red-700 hover:bg-red-50"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50";
    return (
        <button type="button" onClick={onClick} disabled={disabled} className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium disabled:opacity-60 ${cls}`}>
            {children}
        </button>
    );
}

function EmptyCard({ text }: { text: string }) {
    return <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center text-slate-500 text-sm">{text}</div>;
}

function RequestsTab({
    extensions,
    pendingLoans,
    onAction,
    onChanged,
    onError,
}: {
    extensions: PendingExtension[];
    pendingLoans: Loan[];
    onAction: (kind: ActionKind, loan: Loan) => void;
    onChanged: (msg: string) => void;
    onError: (msg: string) => void;
}) {
    const [busy, setBusy] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const { base } = useScope();

    const decideExtension = async (ext: PendingExtension, approve: boolean) => {
        setBusy(ext.id);
        try {
            await api(`${base}/loans`, "PATCH", { action: "extension", extensionId: ext.id, approve, note: notes[ext.id] || "" });
            onChanged(approve ? "মেয়াদ বাড়ানো হয়েছে।" : "মেয়াদ বাড়ানোর আবেদন রিজেক্ট করা হয়েছে।");
        } catch (e) {
            onError(e instanceof Error ? e.message : "করা যায়নি।");
        } finally {
            setBusy(null);
        }
    };

    if (pendingLoans.length === 0 && extensions.length === 0) {
        return <EmptyCard text="এখন কোনো অপেক্ষমাণ রিকোয়েস্ট নেই। 🎉" />;
    }

    return (
        <div className="space-y-5">
            {pendingLoans.length > 0 && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
                    <h2 className="font-semibold text-slate-800 mb-3">বই নেওয়ার রিকোয়েস্ট ({pendingLoans.length})</h2>
                    <div className="divide-y divide-slate-100">
                        {pendingLoans.map((loan) => (
                            <div key={loan.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                                <div className="flex gap-3 flex-1 min-w-0">
                                    <BookCover title={loan.book.title} coverUrl={loan.book.coverUrl} className="w-12 aspect-[3/4] rounded shrink-0" />
                                    <div className="min-w-0">
                                        <div className="font-medium text-slate-800">{loan.book.title}</div>
                                        <StudentLine loan={loan} />
                                        <div className="text-xs text-slate-500">
                                            {formatDate(loan.startDate)} → {formatDate(loan.dueDate)} · রিকোয়েস্ট {formatDateTime(loan.requestedAt)}
                                        </div>
                                        {loan.requestNote && <div className="text-xs text-slate-600 mt-1">“{loan.requestNote}”</div>}
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2 sm:justify-end">
                                    <Btn tone="primary" onClick={() => onAction("approve", loan)}>অ্যাপ্রুভ</Btn>
                                    <Btn onClick={() => onAction("issue", loan)}>সরাসরি বই দিন</Btn>
                                    <Btn tone="danger" onClick={() => onAction("reject", loan)}>রিজেক্ট</Btn>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {extensions.length > 0 && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
                    <h2 className="font-semibold text-slate-800 mb-3">মেয়াদ বাড়ানোর আবেদন ({extensions.length})</h2>
                    <div className="divide-y divide-slate-100">
                        {extensions.map((ext) => (
                            <div key={ext.id} className="py-3 flex flex-col lg:flex-row lg:items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="font-medium text-slate-800">{ext.loan.book.title}</div>
                                    <StudentLine loan={ext.loan} />
                                    <div className="text-sm text-slate-600">
                                        {formatDate(ext.previousDueDate)} → <strong>{formatDate(ext.requestedDueDate)}</strong>
                                    </div>
                                    {ext.reason && <div className="text-xs text-slate-600 mt-1">কারণ: {ext.reason}</div>}
                                </div>
                                <input
                                    value={notes[ext.id] ?? ""}
                                    onChange={(e) => setNotes((n) => ({ ...n, [ext.id]: e.target.value }))}
                                    placeholder="মন্তব্য (ঐচ্ছিক)"
                                    className={`${inputClass} lg:w-56`}
                                />
                                <div className="flex gap-2">
                                    <Btn tone="primary" disabled={busy === ext.id} onClick={() => decideExtension(ext, true)}>
                                        মঞ্জুর
                                    </Btn>
                                    <Btn tone="danger" disabled={busy === ext.id} onClick={() => decideExtension(ext, false)}>
                                        রিজেক্ট
                                    </Btn>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}

function OutTab({ today, loans, onAction }: { today: string; loans: Loan[]; onAction: (kind: ActionKind, loan: Loan) => void }) {
    const [filter, setFilter] = useState<"all" | "overdue" | "approved" | "borrowed">("all");
    const [q, setQ] = useState("");
    const rows = loans.filter((l) => {
        if (filter === "overdue" && !isOverdue(l, today)) return false;
        if (filter === "approved" && l.status !== "APPROVED") return false;
        if (filter === "borrowed" && l.status !== "BORROWED") return false;
        const s = q.trim().toLowerCase();
        return !s || [l.studentRoll, l.studentName, l.studentBatchName, l.book.title].some((v) => v.toLowerCase().includes(s));
    });
    rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    return (
        <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="রোল, নাম, ব্যাচ বা বই…" className={`${inputClass} sm:flex-1`} />
                <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className={`${inputClass} sm:w-56`}>
                    <option value="all">সব</option>
                    <option value="overdue">শুধু ওভারডিউ</option>
                    <option value="approved">অ্যাপ্রুভড (এখনো নেয়নি)</option>
                    <option value="borrowed">স্টুডেন্টের কাছে</option>
                </select>
            </div>
            {rows.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-8">কিছু নেই।</p>
            ) : (
                <div className="divide-y divide-slate-100">
                    {rows.map((loan) => {
                        const overdue = isOverdue(loan, today);
                        const notCollected = loan.status === "APPROVED" && loan.startDate < today;
                        return (
                            <div key={loan.id} className={`py-3 flex flex-col lg:flex-row lg:items-center gap-3 ${overdue ? "bg-red-50/60 -mx-2 px-2 rounded-lg" : ""}`}>
                                <div className="flex gap-3 flex-1 min-w-0">
                                    <BookCover title={loan.book.title} coverUrl={loan.book.coverUrl} className="w-12 aspect-[3/4] rounded shrink-0" />
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-medium text-slate-800">{loan.book.title}</span>
                                            <StatusBadge status={loan.status} label={loan.status === "APPROVED" ? "অ্যাপ্রুভড" : loan.status === "BORROWED" ? "স্টুডেন্টের কাছে" : undefined} overdue={overdue} />
                                        </div>
                                        <StudentLine loan={loan} />
                                        <div className="text-xs text-slate-500">
                                            {formatDate(loan.startDate)} → {formatDate(loan.dueDate)}
                                            {loan.status === "BORROWED" && (
                                                <>
                                                    {" · "}
                                                    <DueText dueDate={loan.dueDate} today={today} />
                                                </>
                                            )}
                                            {loan.issuedAt && ` · দেওয়া হয়েছে ${formatDateTime(loan.issuedAt)}`}
                                        </div>
                                        {notCollected && <div className="text-xs text-amber-700 mt-0.5">নির্ধারিত দিন পেরিয়ে গেছে, এখনো বই নিতে আসেনি।</div>}
                                        {loan.extensions.length > 0 && <div className="text-xs text-amber-700 mt-0.5">মেয়াদ বাড়ানোর আবেদন অপেক্ষমাণ</div>}
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2 lg:justify-end">
                                    {loan.status === "APPROVED" && (
                                        <>
                                            <Btn tone="primary" onClick={() => onAction("issue", loan)}>বই দিয়েছি</Btn>
                                            <Btn onClick={() => onAction("set_due", loan)}>তারিখ বদলান</Btn>
                                            <Btn tone="danger" onClick={() => onAction("cancel", loan)}>বাতিল</Btn>
                                        </>
                                    )}
                                    {loan.status === "BORROWED" && (
                                        <>
                                            <Btn tone="primary" onClick={() => onAction("return", loan)}>✔ বই পেয়েছি</Btn>
                                            <Btn onClick={() => onAction("set_due", loan)}>তারিখ বদলান</Btn>
                                            <Btn tone="danger" onClick={() => onAction("lost", loan)}>হারানো</Btn>
                                            <Btn tone="danger" onClick={() => onAction("damaged", loan)}>নষ্ট</Btn>
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

function ActionDialog({
    kind,
    loan,
    today,
    onClose,
    onDone,
}: {
    kind: ActionKind;
    loan: Loan;
    today: string;
    onClose: () => void;
    onDone: (msg: string) => void;
}) {
    const text = ACTION_TEXT[kind];
    const { base } = useScope();
    const [note, setNote] = useState("");
    const [dueDate, setDueDate] = useState(loan.dueDate < today ? today : loan.dueDate);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const needsNote = kind === "reject";

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            if (kind === "set_due") {
                await api(`${base}/loans`, "PATCH", { action: "set_due", loanId: loan.id, dueDate });
            } else {
                await api(`${base}/loans`, "PATCH", {
                    action: kind,
                    loanId: loan.id,
                    note,
                    ...(kind === "issue" && dueDate !== loan.dueDate ? { dueDate } : {}),
                });
            }
            onDone(`${text.button}: ${loan.book.title} (রোল ${loan.studentRoll})`);
        } catch (err) {
            setError(err instanceof Error ? err.message : "করা যায়নি।");
            setBusy(false);
        }
    };

    return (
        <Modal open onClose={onClose} title={text.title}>
            <form onSubmit={submit} className="space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="font-medium text-slate-800">{loan.book.title}</div>
                    <StudentLine loan={loan} />
                    <div className="text-xs text-slate-500">
                        {formatDate(loan.startDate)} → {formatDate(loan.dueDate)} · {statusLabel(loan.status)}
                    </div>
                </div>
                {text.help && <p className="text-sm text-slate-600">{text.help}</p>}
                {error && <div className="p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">{error}</div>}
                {(kind === "issue" || kind === "set_due") && (
                    <label className="block">
                        <span className="block text-sm font-medium text-slate-700 mb-1">ফেরতের তারিখ</span>
                        <input type="date" value={dueDate} min={kind === "issue" ? today : loan.startDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} required />
                    </label>
                )}
                {text.noteLabel && (
                    <label className="block">
                        <span className="block text-sm font-medium text-slate-700 mb-1">{text.noteLabel}</span>
                        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className={inputClass} required={needsNote} />
                    </label>
                )}
                <div className="flex gap-2 justify-end">
                    <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">
                        বাদ দিন
                    </button>
                    <button type="submit" disabled={busy} className={`px-4 py-2 rounded-lg text-white text-sm font-medium disabled:opacity-60 ${text.tone}`}>
                        {busy ? "সেভ হচ্ছে…" : text.button}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

// ------------------------------------------------------------------ books

/** Shrinks a phone photo to ≤ 900px on its long side as a JPEG before upload. */
async function shrinkImage(file: File): Promise<Blob> {
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error("ছবিটি পড়া যায়নি।"));
            el.src = url;
        });
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        return await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("ছবিটি প্রসেস করা যায়নি।"))), "image/jpeg", 0.85)
        );
    } finally {
        URL.revokeObjectURL(url);
    }
}

type BookForm = { id?: string; title: string; author: string; category: string; description: string; coverUrl: string; totalCopies: string; courseIds: string[] };
const EMPTY_FORM: BookForm = { title: "", author: "", category: "", description: "", coverUrl: "", totalCopies: "1", courseIds: [] };

function BooksTab({
    books,
    courses,
    courseId,
    onChanged,
    onError,
}: {
    books: Book[];
    courses: CourseInfo[];
    courseId: string;
    onChanged: (msg: string) => void;
    onError: (msg: string) => void;
}) {
    const { central, base } = useScope();
    // A new book goes to every course whose library is on, unless unticked.
    const defaultCourseIds = useMemo(() => courses.filter((c) => c.active && c.enabled).map((c) => c.id), [courses]);
    const [form, setForm] = useState<BookForm | null>(null);
    const [showArchived, setShowArchived] = useState(false);
    const [q, setQ] = useState("");
    const [busy, setBusy] = useState<string | null>(null);

    const categories = useMemo(() => [...new Set(books.map((b) => b.category).filter(Boolean) as string[])].sort(), [books]);
    const rows = books.filter((b) => {
        if (b.isArchived !== showArchived) return false;
        if (courseId && !b.courseIds.includes(courseId)) return false;
        const s = q.trim().toLowerCase();
        return !s || [b.title, b.author, b.category].some((v) => v?.toLowerCase().includes(s));
    });

    const patch = async (book: Book, body: Record<string, unknown>, msg: string) => {
        setBusy(book.id);
        try {
            await api(`${base}/books`, "PATCH", { id: book.id, ...body });
            onChanged(msg);
        } catch (e) {
            onError(e instanceof Error ? e.message : "করা যায়নি।");
        } finally {
            setBusy(null);
        }
    };

    const remove = async (book: Book) => {
        if (!window.confirm(`"${book.title}" ডিলিট করবেন?`)) return;
        setBusy(book.id);
        try {
            await api(`${base}/books?id=${encodeURIComponent(book.id)}`, "DELETE");
            onChanged("বই ডিলিট করা হয়েছে।");
        } catch (e) {
            onError(e instanceof Error ? e.message : "করা যায়নি।");
        } finally {
            setBusy(null);
        }
    };

    return (
        <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
            {central ? (
                <BulkImport books={books} courses={courses} defaultCourseIds={defaultCourseIds} onDone={onChanged} onError={onError} />
            ) : (
                <div className="mb-4 p-3 rounded-xl bg-sky-50 border border-sky-100 text-sm text-sky-900">
                    বই যোগ, এডিট ও কপির সংখ্যা এখন <strong>Central Library</strong> থেকে ঠিক হয়। কপিগুলো অন্য কোর্সের সাথে ভাগ করা হতে পারে।
                </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="বই খুঁজুন…" className={`${inputClass} sm:flex-1`} />
                <label className="flex items-center gap-2 text-sm text-slate-600 px-1 whitespace-nowrap">
                    <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                    Archive করা বই
                </label>
                {central && (
                    <button type="button" onClick={() => setForm({ ...EMPTY_FORM, courseIds: defaultCourseIds })} className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium whitespace-nowrap">
                        + নতুন বই
                    </button>
                )}
            </div>

            {rows.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-10">{showArchived ? "কোনো archive করা বই নেই।" : central ? "এখনো কোনো বই নেই। \"+ নতুন বই\" চেপে যোগ করুন।" : "এই কোর্সে এখনো কোনো বই নেই।"}</p>
            ) : (
                <div className="divide-y divide-slate-100">
                    {rows.map((b) => (
                        <div key={b.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="flex gap-3 flex-1 min-w-0">
                                <BookCover title={b.title} coverUrl={b.coverUrl} className="w-14 aspect-[3/4] rounded shrink-0" />
                                <div className="min-w-0">
                                    <div className="font-medium text-slate-800">{b.title}</div>
                                    <div className="text-xs text-slate-500">
                                        {[b.author, b.category].filter(Boolean).join(" · ") || "—"}
                                    </div>
                                    <div className="text-xs mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span>মোট <strong>{b.total}</strong></span>
                                        <span>বাইরে/অপেক্ষমাণ <strong>{b.out}</strong></span>
                                        <span className={b.available ? "text-emerald-700" : "text-red-600"}>
                                            অ্যাভেলেবল <strong>{b.available}</strong>
                                        </span>
                                        {!central && b.outElsewhere > 0 && <span className="text-indigo-700">অন্য কোর্সে <strong>{b.outElsewhere}</strong></span>}
                                        <span className="text-slate-500">মোট {b.timesBorrowed} বার নেওয়া হয়েছে</span>
                                    </div>
                                    {central && (
                                        <div className="mt-1 flex flex-wrap gap-1">
                                            {courses.filter((c) => b.courseIds.includes(c.id)).map((c) => <CourseTag key={c.id} name={c.name} />)}
                                            {b.courseIds.length === 0 && <span className="text-xs text-amber-700">কোনো কোর্সে দেখাচ্ছে না</span>}
                                        </div>
                                    )}
                                </div>
                            </div>
                            {central && (
                            <div className="flex flex-wrap gap-2 sm:justify-end">
                                <Btn
                                    onClick={() =>
                                        setForm({
                                            id: b.id,
                                            title: b.title,
                                            author: b.author ?? "",
                                            category: b.category ?? "",
                                            description: b.description ?? "",
                                            coverUrl: b.coverUrl ?? "",
                                            totalCopies: String(b.totalCopies),
                                            courseIds: b.courseIds,
                                        })
                                    }
                                >
                                    এডিট
                                </Btn>
                                {b.isArchived ? (
                                    <Btn disabled={busy === b.id} onClick={() => patch(b, { isArchived: false }, "বইটি আবার লাইব্রেরিতে দেখাবে।")}>
                                        ফিরিয়ে আনুন
                                    </Btn>
                                ) : (
                                    <Btn disabled={busy === b.id} onClick={() => patch(b, { isArchived: true }, "বইটি archive করা হয়েছে।")}>
                                        Archive
                                    </Btn>
                                )}
                                {b.timesBorrowed === 0 && b.out === 0 && (
                                    <Btn tone="danger" disabled={busy === b.id} onClick={() => remove(b)}>
                                        ডিলিট
                                    </Btn>
                                )}
                            </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {form && (
                <BookFormDialog
                    initial={form}
                    categories={categories}
                    courses={courses}
                    onClose={() => setForm(null)}
                    onSaved={(msg) => {
                        setForm(null);
                        onChanged(msg);
                    }}
                />
            )}
        </section>
    );
}

function BookFormDialog({
    initial,
    categories,
    courses,
    onClose,
    onSaved,
}: {
    initial: BookForm;
    categories: string[];
    courses: CourseInfo[];
    onClose: () => void;
    onSaved: (msg: string) => void;
}) {
    const { base } = useScope();
    const [form, setForm] = useState<BookForm>(initial);
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState("");
    const cameraRef = useRef<HTMLInputElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const set = (k: Exclude<keyof BookForm, "courseIds">) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const upload = async (file: File | undefined) => {
        if (!file) return;
        setUploading(true);
        setError("");
        try {
            const blob = await shrinkImage(file);
            const fd = new FormData();
            fd.append("file", new File([blob], "cover.jpg", { type: "image/jpeg" }));
            const res = await fetch(`${base}/cover`, { method: "POST", body: fd });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || "ছবি আপলোড করা যায়নি।");
            setForm((f) => ({ ...f, coverUrl: body.url }));
        } catch (e) {
            setError(e instanceof Error ? e.message : "ছবি আপলোড করা যায়নি।");
        } finally {
            setUploading(false);
        }
    };

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const payload = {
            title: form.title,
            author: form.author,
            category: form.category,
            description: form.description,
            coverUrl: form.coverUrl || null,
            totalCopies: Number(form.totalCopies),
            courseIds: form.courseIds,
        };
        try {
            if (form.id) {
                await api(`${base}/books`, "PATCH", { id: form.id, ...payload });
                onSaved("বইয়ের তথ্য আপডেট হয়েছে।");
            } else {
                await api(`${base}/books`, "POST", payload);
                onSaved("নতুন বই যোগ হয়েছে।");
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "সেভ করা যায়নি।");
            setBusy(false);
        }
    };

    return (
        <Modal open onClose={onClose} title={form.id ? "বই এডিট করুন" : "নতুন বই যোগ করুন"} wide>
            <form onSubmit={submit} className="space-y-4">
                {error && <div className="p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">{error}</div>}
                <div className="flex flex-col sm:flex-row gap-4">
                    <div className="sm:w-40 shrink-0 space-y-2">
                        <BookCover title={form.title || "কভার"} coverUrl={form.coverUrl || null} className="w-32 sm:w-40 aspect-[3/4] rounded-xl mx-auto" />
                        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                        <div className="flex sm:flex-col gap-2 justify-center">
                            <button type="button" disabled={uploading} onClick={() => cameraRef.current?.click()} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50">
                                📷 ছবি তুলুন
                            </button>
                            <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50">
                                🖼️ ফাইল থেকে
                            </button>
                            {form.coverUrl && (
                                <button type="button" onClick={() => setForm((f) => ({ ...f, coverUrl: "" }))} className="px-3 py-1.5 rounded-lg text-xs text-red-600 hover:bg-red-50">
                                    ছবি সরান
                                </button>
                            )}
                        </div>
                        {uploading && <p className="text-xs text-slate-500 text-center">আপলোড হচ্ছে…</p>}
                        <p className="text-[11px] text-slate-400 text-center">কভার ছবি ঐচ্ছিক</p>
                    </div>
                    <div className="flex-1 space-y-3">
                        <label className="block">
                            <span className="block text-sm font-medium text-slate-700 mb-1">বইয়ের নাম *</span>
                            <input value={form.title} onChange={set("title")} maxLength={200} className={inputClass} required />
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1">লেখক</span>
                                <input value={form.author} onChange={set("author")} maxLength={200} className={inputClass} />
                            </label>
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1">ক্যাটাগরি</span>
                                <input value={form.category} onChange={set("category")} maxLength={100} list="library-categories" className={inputClass} />
                                <datalist id="library-categories">
                                    {categories.map((c) => (
                                        <option key={c} value={c} />
                                    ))}
                                </datalist>
                            </label>
                        </div>
                        <label className="block">
                            <span className="block text-sm font-medium text-slate-700 mb-1">মোট কত কপি আছে (সব কোর্স মিলে) *</span>
                            <input type="number" min={0} max={1000} step={1} value={form.totalCopies} onChange={set("totalCopies")} className={`${inputClass} sm:w-40`} required />
                        </label>
                        <CoursePicker courses={courses} value={form.courseIds} onChange={(courseIds) => setForm((f) => ({ ...f, courseIds }))} />
                        <label className="block">
                            <span className="block text-sm font-medium text-slate-700 mb-1">বিবরণ</span>
                            <textarea value={form.description} onChange={set("description")} rows={3} maxLength={2000} className={inputClass} />
                        </label>
                    </div>
                </div>
                <div className="flex gap-2 justify-end">
                    <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">
                        বাদ দিন
                    </button>
                    <button type="submit" disabled={busy || uploading} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-60">
                        {busy ? "সেভ হচ্ছে…" : "সেভ করুন"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

// ------------------------------------------------------------------ history

type HistoryData = {
    today: string;
    loans: Loan[];
    students: { studentUid: string; courseName: string; roll: string; name: string; batchName: string; count: number }[];
};

function HistoryTab({ courseId }: { courseId: string }) {
    const { central, base } = useScope();
    const [status, setStatus] = useState("ALL");
    const [q, setQ] = useState("");
    const [query, setQuery] = useState("");
    const [data, setData] = useState<HistoryData | null>(null);
    const [error, setError] = useState("");
    const [view, setView] = useState<"records" | "students">("records");

    useEffect(() => {
        const t = window.setTimeout(() => setQuery(q), 350);
        return () => window.clearTimeout(t);
    }, [q]);

    useEffect(() => {
        let alive = true;
        const params = new URLSearchParams({ status, q: query, courseId });
        api(`${base}/loans?${params}`, "GET")
            .then((d) => alive && (setData(d), setError("")))
            .catch((e) => alive && setError(e instanceof Error ? e.message : "লোড করা যায়নি।"));
        return () => {
            alive = false;
        };
    }, [status, query, base, courseId]);

    const exportXlsx = async () => {
        if (!data) return;
        const XLSX = await import("xlsx");
        const rows = data.loans.map((l) => ({
            Book: l.book.title,
            Author: l.book.author ?? "",
            Roll: l.studentRoll,
            Name: l.studentName,
            Batch: l.studentBatchName,
            ...(central ? { Course: l.course.name } : {}),
            Status: l.status,
            From: l.startDate,
            Due: l.dueDate,
            Requested: formatDateTime(l.requestedAt),
            "Approved/Rejected by": l.decidedByName ?? "",
            "Issued at": formatDateTime(l.issuedAt),
            "Issued by": l.issuedByName ?? "",
            "Returned at": formatDateTime(l.returnedAt),
            "Returned to": l.returnedByName ?? "",
            Extensions: l.extensions.filter((e) => e.status === "APPROVED").length,
            Note: l.reviewNote ?? "",
        }));
        const students = data.students.map((s) => ({ Roll: s.roll, Name: s.name, Batch: s.batchName, ...(central ? { Course: s.courseName } : {}), "Books taken": s.count }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Records");
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(students), "Students");
        XLSX.writeFile(wb, `library-records-${data.today}.xlsx`);
    };

    return (
        <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6">
            <div className="flex flex-col lg:flex-row gap-2 mb-4">
                <div className="flex gap-1 bg-slate-100 rounded-lg p-1 shrink-0">
                    <button type="button" onClick={() => setView("records")} className={`px-3 py-1.5 rounded-md text-sm ${view === "records" ? "bg-white shadow-sm font-medium" : "text-slate-600"}`}>
                        সব রেকর্ড
                    </button>
                    <button type="button" onClick={() => setView("students")} className={`px-3 py-1.5 rounded-md text-sm ${view === "students" ? "bg-white shadow-sm font-medium" : "text-slate-600"}`}>
                        স্টুডেন্ট অনুযায়ী
                    </button>
                </div>
                {view === "records" && (
                    <>
                        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="রোল, নাম, ব্যাচ বা বই…" className={`${inputClass} lg:flex-1`} />
                        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputClass} lg:w-48`}>
                            <option value="ALL">সব স্ট্যাটাস</option>
                            {LOAN_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                    {s}: {statusLabel(s)}
                                </option>
                            ))}
                        </select>
                    </>
                )}
                <button type="button" onClick={exportXlsx} disabled={!data} className="px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium hover:bg-slate-50 whitespace-nowrap lg:ml-auto">
                    ⬇ Excel
                </button>
            </div>

            {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
            {!data ? (
                <p className="text-center text-sm text-slate-500 py-8">লোড হচ্ছে…</p>
            ) : view === "students" ? (
                data.students.length === 0 ? (
                    <p className="text-center text-sm text-slate-500 py-8">এখনো কেউ বই নেয়নি।</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-slate-500 border-b">
                                    <th className="py-2 pr-3">রোল</th>
                                    <th className="py-2 pr-3">নাম</th>
                                    <th className="py-2 pr-3">ব্যাচ</th>
                                    {central && <th className="py-2 pr-3">কোর্স</th>}
                                    <th className="py-2 text-right">মোট বই নিয়েছে</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.students.map((s) => (
                                    <tr key={s.studentUid} className="border-b border-slate-50">
                                        <td className="py-2 pr-3 font-medium">{s.roll}</td>
                                        <td className="py-2 pr-3">{s.name}</td>
                                        <td className="py-2 pr-3 text-slate-500">{s.batchName}</td>
                                        {central && <td className="py-2 pr-3 text-slate-500">{s.courseName}</td>}
                                        <td className="py-2 text-right font-semibold">{s.count}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            ) : data.loans.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-8">কোনো রেকর্ড নেই।</p>
            ) : (
                <div className="divide-y divide-slate-100">
                    {data.loans.map((l) => (
                        <details key={l.id} className="py-2.5 group">
                            <summary className="flex flex-wrap items-center gap-x-3 gap-y-1 cursor-pointer list-none">
                                <StatusBadge status={l.status} overdue={isOverdue(l, data.today)} />
                                <span className="font-medium text-slate-800">{l.book.title}</span>
                                <span className="text-sm text-slate-600">
                                    রোল {l.studentRoll} · {l.studentName}
                                </span>
                                {central && <CourseTag name={l.course.name} />}
                                <span className="text-xs text-slate-500 ml-auto">
                                    {formatDate(l.startDate)} → {formatDate(l.dueDate)}
                                </span>
                            </summary>
                            <div className="mt-2 ml-1 text-xs text-slate-600 space-y-0.5 border-l-2 border-slate-100 pl-3">
                                <div>রিকোয়েস্ট: {formatDateTime(l.requestedAt)}{l.studentBatchName ? ` · ব্যাচ ${l.studentBatchName}` : ""}</div>
                                {l.requestNote && <div>স্টুডেন্টের মন্তব্য: {l.requestNote}</div>}
                                {l.decidedAt && <div>সিদ্ধান্ত: {formatDateTime(l.decidedAt)} · {l.decidedByName}</div>}
                                {l.issuedAt && <div>বই দেওয়া হয়েছে: {formatDateTime(l.issuedAt)} · {l.issuedByName}</div>}
                                {l.returnedAt && <div>ফেরত: {formatDateTime(l.returnedAt)} · {l.returnedByName}</div>}
                                {l.closedAt && <div>বন্ধ ({statusLabel(l.status)}): {formatDateTime(l.closedAt)} · {l.closedByName}</div>}
                                {l.extensions.map((e) => (
                                    <div key={e.id}>
                                        মেয়াদ বাড়ানো: {formatDate(e.previousDueDate)} → {formatDate(e.requestedDueDate)} · {e.status}
                                        {e.decidedByName ? ` · ${e.decidedByName}` : ""}
                                    </div>
                                ))}
                                {l.reviewNote && <div>নোট: {l.reviewNote}</div>}
                            </div>
                        </details>
                    ))}
                </div>
            )}
        </section>
    );
}

// ------------------------------------------------------------------ settings

function SettingsTab({
    course,
    missing,
    onSaved,
    onError,
}: {
    course: CourseInfo;
    /** Central page: books on the shelf this course does not have yet. */
    missing: number;
    onSaved: (msg: string) => void;
    onError: (msg: string) => void;
}) {
    const { central, base } = useScope();
    const [days, setDays] = useState(String(course.maxLoanDays));
    const [busy, setBusy] = useState(false);
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            await api(base, "PUT", { maxLoanDays: Number(days), courseId: course.id });
            onSaved("সেটিংস সেভ হয়েছে।");
        } catch (err) {
            onError(err instanceof Error ? err.message : "সেভ করা যায়নি।");
        } finally {
            setBusy(false);
        }
    };
    const addAll = async () => {
        if (!window.confirm(`বাকি ${missing}টি বই "${course.name}" কোর্সেও দেখাবেন?`)) return;
        setBusy(true);
        try {
            const { added } = await api(`${base}/courses`, "POST", { courseId: course.id });
            onSaved(`${added}টি বই "${course.name}" কোর্সে যোগ হয়েছে।`);
        } catch (err) {
            onError(err instanceof Error ? err.message : "করা যায়নি।");
        } finally {
            setBusy(false);
        }
    };
    return (
        <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6 space-y-5 max-w-2xl">
            {central && (
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-slate-800 mr-auto">{course.name}</h2>
                    {missing > 0 ? (
                        <Btn disabled={busy} onClick={addAll}>বাকি {missing}টি বই এই কোর্সে দিন</Btn>
                    ) : (
                        <span className="text-xs text-emerald-700">সব বই এই কোর্সে আছে</span>
                    )}
                </div>
            )}
            <form onSubmit={save} className="space-y-3">
                <label className="block">
                    <span className="block text-sm font-medium text-slate-700 mb-1">একজন স্টুডেন্ট সর্বোচ্চ কত দিনের জন্য বই নিতে পারবে</span>
                    <div className="flex gap-2 items-center">
                        <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className={`${inputClass} w-32`} required />
                        <span className="text-sm text-slate-600">দিন</span>
                    </div>
                </label>
                <p className="text-xs text-slate-500">মেয়াদ বাড়ানোর আবেদনেও আজ থেকে এই কয়দিন পর্যন্ত তারিখ চাওয়া যাবে। আগে থেকে চলা বইয়ের তারিখ বদলাবে না।</p>
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-60">
                    {busy ? "সেভ হচ্ছে…" : "সেভ করুন"}
                </button>
            </form>
            <div className="text-sm text-slate-600 space-y-2 border-t border-slate-100 pt-4">
                <div>
                    স্টুডেন্টদের জন্য লাইব্রেরি: <strong className={course.enabled ? "text-emerald-700" : "text-amber-700"}>{course.enabled ? "চালু" : "বন্ধ"}</strong>
                    <span className="text-slate-500"> (Super Admin → কোর্সের Features → &quot;Book Library&quot;)</span>
                </div>
                <div>
                    ইমেইল নোটিফিকেশন: <strong className={course.emailEnabled ? "text-emerald-700" : "text-slate-500"}>{course.emailEnabled ? "চালু" : "বন্ধ"}</strong>
                    <span className="text-slate-500">
                        {" "}
                        (অ্যাপ্রুভ/রিজেক্ট, ফেরতের আগের দিনের রিমাইন্ডার আর ওভারডিউ অ্যালার্ট ইমেইলে যাবে কিনা, কোর্সের &quot;Email Notifications&quot; ফিচার দিয়ে নিয়ন্ত্রিত)
                    </span>
                </div>
                <div className="text-slate-500">পোর্টালের ভেতরে স্টুডেন্টরা সবসময় সাইডবারের ব্যাজ আর লাইব্রেরি পেজে আপডেট দেখতে পাবে।</div>
            </div>
        </section>
    );
}
