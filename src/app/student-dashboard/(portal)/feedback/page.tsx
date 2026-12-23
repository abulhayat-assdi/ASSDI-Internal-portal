"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatFileSize } from "@/components/feedback/AttachmentList";
import MyFeedbackList from "@/components/feedback/MyFeedbackList";
import { checkFeedbackFile, FEEDBACK_FILE_ACCEPT, MAX_FEEDBACK_FILES } from "@/lib/feedbackFiles";
import * as feedbackService from "@/services/feedbackService";
import type { FeedbackCategory } from "@/services/feedbackService";

const CATEGORY_OPTIONS: { value: FeedbackCategory; label: string }[] = [
    { value: "CourseContent", label: "Course Content" },
    { value: "Teacher", label: "Teacher" },
    { value: "Facilities", label: "Facilities" },
    { value: "Administration", label: "Administration" },
    { value: "Other", label: "Other" },
];

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_OPTIONS.map((o) => [o.value, o.label])) as Record<FeedbackCategory, string>;

export default function StudentFeedbackPage() {
    const [category, setCategory] = useState<FeedbackCategory>("CourseContent");
    const [rating, setRating] = useState(5);
    const [message, setMessage] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [submitted, setSubmitted] = useState(false);
    const [openForms, setOpenForms] = useState<feedbackService.OpenFeedbackForm[]>([]);
    const [formId, setFormId] = useState<string | null>(null);

    const [files, setFiles] = useState<File[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);
    const [tab, setTab] = useState<"new" | "mine">("new");
    // null = not loaded yet (or the load failed).
    const [mine, setMine] = useState<feedbackService.MyFeedback[] | null>(null);
    const [mineError, setMineError] = useState("");

    const loadMine = useCallback(async () => {
        try {
            const items = await feedbackService.getMyFeedback();
            setMine(items);
            setMineError("");
            return items;
        } catch (err) {
            setMineError(err instanceof Error ? err.message : "ফিডব্যাক লোড করা যায়নি।");
            return [];
        }
    }, []);

    useEffect(() => {
        feedbackService.getOpenFeedbackForms().then(setOpenForms);
        loadMine();
    }, [loadMine]);

    const newReplies = mine?.filter((f) => f.isNewReply).length ?? 0;

    const openNewTab = () => {
        setTab("new");
        // The "new reply" labels stay up while the list is open, then clear.
        setMine((prev) => prev?.map((f) => ({ ...f, isNewReply: false })) ?? null);
    };

    const openMine = async () => {
        setTab("mine");
        const unseen = (await loadMine()).filter((f) => f.isNewReply).map((f) => f.id);
        if (unseen.length) await feedbackService.markRepliesSeen(unseen).catch(() => undefined);
    };

    const addFiles = (picked: File[]) => {
        const problem =
            picked.map(checkFeedbackFile).find(Boolean) ??
            (files.length + picked.length > MAX_FEEDBACK_FILES ? `সর্বোচ্চ ${MAX_FEEDBACK_FILES}টি ফাইল দেওয়া যাবে।` : null);
        if (problem) {
            setError(problem);
            return;
        }
        setError("");
        setFiles((prev) => [...prev, ...picked]);
    };

    const activeForm = openForms.find((f) => f.id === formId) ?? null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!message.trim()) {
            setError("অনুগ্রহ করে আপনার মতামত লিখুন।");
            return;
        }
        setError("");
        setSubmitting(true);
        try {
            await feedbackService.submitFeedback(category, message.trim(), rating, activeForm?.id, files);
            setSubmitted(true);
            setMessage("");
            setFiles([]);
            loadMine();
            setRating(5);
            setCategory("CourseContent");
        } catch (err) {
            setError(err instanceof Error ? err.message : "ফিডব্যাক পাঠাতে ব্যর্থ হয়েছে।");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="max-w-2xl mx-auto space-y-4 sm:space-y-6">
            <div className="flex items-center gap-3">
                <div className="w-1 h-10 bg-[#059669] rounded-full"></div>
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">ফিডব্যাক দিন</h1>
                    <p className="text-sm text-gray-500 mt-1">
                        আপনার মতামত সম্পূর্ণ গোপন থাকবে — শুধুমাত্র আপনার ব্যাচ দেখা যাবে, নাম বা রোল কোনো টিচার বা এডমিন দেখতে পারবে না।
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
                {([["new", "ফিডব্যাক দিন"], ["mine", "আমার ফিডব্যাক ও রিপ্লাই"]] as const).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={tab === key}
                        onClick={key === "mine" ? openMine : openNewTab}
                        className={`flex-1 px-3 py-2 rounded-lg text-sm font-semibold transition-colors ${
                            tab === key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        }`}
                    >
                        {label}
                        {key === "mine" && tab !== "mine" && newReplies > 0 && (
                            <span className="ml-2 px-2 py-0.5 bg-red-600 text-white text-xs font-bold rounded-full">{newReplies}</span>
                        )}
                    </button>
                ))}
            </div>

            {tab === "mine" && (
                mineError ? (
                    <div className="p-3 bg-red-50 text-red-700 border border-red-100 rounded-lg text-sm">{mineError}</div>
                ) : mine ? (
                    <MyFeedbackList items={mine} labels={CATEGORY_LABELS} />
                ) : (
                    <div className="py-10 text-center text-sm text-gray-500">লোড হচ্ছে...</div>
                )
            )}

            {tab === "new" && openForms.length > 0 && !submitted && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-3">
                    <h2 className="text-sm font-semibold text-gray-700">খোলা ফিডব্যাক ফর্ম</h2>
                    <div className="space-y-2">
                        {openForms.map((f) => (
                            <button
                                key={f.id}
                                type="button"
                                onClick={() => setFormId(formId === f.id ? null : f.id)}
                                className={`w-full text-left px-4 py-3 rounded-xl border transition-colors ${
                                    formId === f.id
                                        ? "bg-emerald-50 border-[#059669]"
                                        : "bg-gray-50 border-gray-200 hover:border-[#059669]"
                                }`}
                            >
                                <p className="text-sm font-bold text-gray-900">{f.title}</p>
                                {f.description && <p className="text-xs text-gray-500 mt-0.5">{f.description}</p>}
                            </button>
                        ))}
                    </div>
                    <p className="text-xs text-gray-400">
                        {activeForm ? "এই ফর্মের জন্য ফিডব্যাক দিচ্ছেন। সাধারণ ফিডব্যাক দিতে ফর্মটিতে আবার চাপ দিন।" : "নির্দিষ্ট কোনো ফর্মে ফিডব্যাক দিতে সেটি বেছে নিন, অথবা নিচে সাধারণ ফিডব্যাক দিন।"}
                    </p>
                </div>
            )}

            {tab === "new" && <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
                {activeForm && !submitted && (
                    <div className="mb-5 p-3 bg-emerald-50 border border-emerald-100 rounded-xl">
                        <p className="text-xs font-semibold text-emerald-700">প্রশ্ন</p>
                        <p className="text-sm font-bold text-gray-900">{activeForm.title}</p>
                    </div>
                )}
                {submitted ? (
                    <div className="text-center py-10">
                        <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-4">
                            <svg className="w-8 h-8 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                        </div>
                        <h3 className="text-lg font-bold text-gray-900">ধন্যবাদ!</h3>
                        <p className="text-gray-500 text-sm mt-1">আপনার ফিডব্যাক গ্রহণ করা হয়েছে। রিপ্লাই এলে “আমার ফিডব্যাক ও রিপ্লাই” ট্যাবে দেখতে পাবেন।</p>
                        <button
                            onClick={() => { setSubmitted(false); setFormId(null); }}
                            className="mt-6 px-5 py-2.5 bg-[#059669] text-white text-sm font-bold rounded-xl hover:bg-[#047857] transition-colors"
                        >
                            আরেকটি ফিডব্যাক দিন
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-5">
                        <div>
                            <label className="block text-sm font-semibold text-gray-700 mb-2">বিষয়</label>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {CATEGORY_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setCategory(opt.value)}
                                        className={`px-3 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                                            category === opt.value
                                                ? "bg-[#059669] text-white border-[#059669]"
                                                : "bg-gray-50 text-gray-600 border-gray-200 hover:border-[#059669]"
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-700 mb-2">রেটিং</label>
                            <div className="flex gap-1">
                                {[1, 2, 3, 4, 5].map((star) => (
                                    <button
                                        key={star}
                                        type="button"
                                        onClick={() => setRating(star)}
                                        aria-label={`${star} star`}
                                        className="p-1.5"
                                    >
                                        <svg
                                            className={`w-8 h-8 ${star <= rating ? "text-yellow-400" : "text-gray-200"}`}
                                            fill="currentColor"
                                            viewBox="0 0 20 20"
                                        >
                                            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                                        </svg>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-700 mb-2">আপনার মতামত</label>
                            <textarea
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                rows={5}
                                placeholder="কোর্স, ক্লাস, টিচার বা সুবিধা নিয়ে আপনার মতামত লিখুন..."
                                className="w-full p-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#059669] bg-gray-50 text-sm"
                            />
                        </div>

                        <div>
                            <p className="block text-sm font-semibold text-gray-700 mb-2">ছবি বা ফাইল (ঐচ্ছিক)</p>
                            <input
                                ref={fileInput}
                                type="file"
                                multiple
                                accept={FEEDBACK_FILE_ACCEPT}
                                aria-label="ছবি বা ফাইল যোগ করুন"
                                className="hidden"
                                onChange={(e) => {
                                    addFiles(Array.from(e.target.files ?? []));
                                    e.target.value = "";
                                }}
                            />
                            {files.length > 0 && (
                                <ul className="space-y-2 mb-2">
                                    {files.map((f, i) => (
                                        <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm">
                                            <span aria-hidden>📎</span>
                                            <span className="flex-1 min-w-0 truncate text-gray-800">{f.name}</span>
                                            <span className="text-xs text-gray-500 flex-shrink-0">{formatFileSize(f.size)}</span>
                                            <button
                                                type="button"
                                                disabled={submitting}
                                                onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                                                aria-label={`${f.name} বাদ দিন`}
                                                className="p-1 text-red-600 font-bold"
                                            >
                                                ✕
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {files.length < MAX_FEEDBACK_FILES && (
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => fileInput.current?.click()}
                                    className="w-full py-3 border-2 border-dashed border-gray-300 rounded-xl text-sm font-semibold text-gray-600 hover:border-[#059669] hover:text-[#059669] transition-colors"
                                >
                                    + ছবি, PDF বা অন্য ফাইল যোগ করুন
                                </button>
                            )}
                            <p className="text-xs text-gray-500 mt-2">
                                সর্বোচ্চ ৩টি ফাইল, প্রতিটি ৫ MB পর্যন্ত। ফাইলের নাম টিচার বা এডমিন দেখতে পাবে না, তবে ফাইলের ভেতরে আপনার নাম বা ছবি থাকলে সেটা দেখা যাবে।
                            </p>
                        </div>

                        {error && (
                            <div className="p-3 bg-red-50 text-red-700 border border-red-100 rounded-lg text-sm">{error}</div>
                        )}

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full py-3 bg-[#059669] text-white font-bold rounded-xl hover:bg-[#047857] transition-colors shadow-sm disabled:opacity-60"
                        >
                            {submitting ? "পাঠানো হচ্ছে..." : "ফিডব্যাক জমা দিন"}
                        </button>
                    </form>
                )}
            </div>}
        </div>
    );
}
