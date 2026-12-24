"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StudentNotificationType } from "@/lib/studentNotifications";

interface Item {
    id: string;
    type: StudentNotificationType;
    title: string;
    body: string;
    href: string | null;
    readAt: string | null;
    createdAt: string;
}

const API = "/api/student/notifications";
const POLL_MS = 60 * 1000;

const ICONS: Record<StudentNotificationType, string> = {
    homework: "📚",
    marks: "✅",
    comment: "💬",
    feedback: "📝",
    attendance: "🕒",
    leave: "🏖️",
    quiz: "❓",
    result: "🏆",
    notice: "📢",
    library: "📖",
    profile: "👤",
};

function when(iso: string): string {
    const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (minutes < 1) return "এইমাত্র";
    if (minutes < 60) return `${minutes} মিনিট আগে`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} ঘণ্টা আগে`;
    return new Date(iso).toLocaleString("en-GB", {
        timeZone: "Asia/Dhaka",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** The student's notifications: homework, marks, replies, attendance decisions and so on. */
export default function StudentNotificationBell() {
    const router = useRouter();
    const [items, setItems] = useState<Item[] | null>(null);
    const [unread, setUnread] = useState(0);
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch(API);
            if (!res.ok) return;
            const data = await res.json();
            setItems(data.items ?? []);
            setUnread(data.unread ?? 0);
        } catch {
            /* offline for a moment: the next round catches up */
        }
    }, []);

    useEffect(() => {
        void load();
        const refresh = () => {
            if (!document.hidden) void load();
        };
        const timer = setInterval(refresh, POLL_MS);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [load]);

    useEffect(() => {
        if (!open) return;
        const outside = (e: MouseEvent) => {
            if (!root.current?.contains(e.target as Node)) setOpen(false);
        };
        const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("mousedown", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    const markRead = async (id?: string) => {
        const now = new Date().toISOString();
        setItems((list) => list?.map((n) => (!n.readAt && (!id || n.id === id) ? { ...n, readAt: now } : n)) ?? list);
        setUnread((n) => (id ? Math.max(0, n - 1) : 0));
        await fetch(API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(id ? { id } : { all: true }),
            // The click may be leaving the page.
            keepalive: true,
        }).catch(() => undefined);
    };

    const openItem = (n: Item) => {
        if (!n.readAt) void markRead(n.id);
        setOpen(false);
        if (n.href) router.push(n.href);
    };

    return (
        <div ref={root} className="relative">
            <button
                type="button"
                onClick={() => {
                    if (!open) void load();
                    setOpen(!open);
                }}
                aria-expanded={open}
                aria-label={unread ? `নোটিফিকেশন, ${unread}টি নতুন` : "নোটিফিকেশন"}
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 text-slate-600 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M14.86 17.08a23.85 23.85 0 0 0 5.45-1.31A8.97 8.97 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.97 8.97 0 0 1-2.31 6.02c1.73.64 3.56 1.08 5.45 1.31m5.72 0a24.26 24.26 0 0 1-5.72 0m5.72 0a3 3 0 1 1-5.72 0"
                    />
                </svg>
                {unread > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                        {unread > 99 ? "99+" : unread}
                    </span>
                )}
            </button>

            {open && (
                <div
                    role="dialog"
                    aria-label="নোটিফিকেশন"
                    className="fixed inset-x-3 top-[4.25rem] flex max-h-[calc(100dvh-10rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:max-h-[70vh] sm:w-96"
                >
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                        <p className="font-semibold text-slate-800">নোটিফিকেশন</p>
                        {unread > 0 && (
                            <button
                                type="button"
                                onClick={() => markRead()}
                                className="text-xs font-semibold text-emerald-700 hover:underline"
                            >
                                সব পড়া হয়েছে
                            </button>
                        )}
                    </div>
                    {items === null ? (
                        <p className="p-8 text-center text-sm text-slate-400">লোড হচ্ছে...</p>
                    ) : items.length === 0 ? (
                        <p className="p-8 text-center text-sm text-slate-500">
                            এখনো কোনো নোটিফিকেশন নেই। হোমওয়ার্ক, মার্কস, ফিডব্যাক বা হাজিরার খবর এখানে আসবে।
                        </p>
                    ) : (
                        <ul className="divide-y divide-slate-100 overflow-y-auto overscroll-contain">
                            {items.map((n) => (
                                <li key={n.id}>
                                    <button
                                        type="button"
                                        onClick={() => openItem(n)}
                                        className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50 ${n.readAt ? "" : "bg-emerald-50/70"}`}
                                    >
                                        <span aria-hidden className="text-lg leading-6">
                                            {ICONS[n.type] ?? "🔔"}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span
                                                className={`block break-words text-sm text-slate-800 ${n.readAt ? "font-medium" : "font-bold"}`}
                                            >
                                                {n.title}
                                            </span>
                                            {n.body && (
                                                <span className="mt-0.5 block whitespace-pre-line break-words text-xs text-slate-600">
                                                    {n.body}
                                                </span>
                                            )}
                                            <span className="mt-1 block text-[11px] text-slate-400">{when(n.createdAt)}</span>
                                        </span>
                                        {!n.readAt && (
                                            <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-emerald-600">
                                                <span className="sr-only">নতুন</span>
                                            </span>
                                        )}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}
