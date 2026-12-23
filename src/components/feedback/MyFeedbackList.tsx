"use client";

import AttachmentList from "@/components/feedback/AttachmentList";
import type { FeedbackCategory, MyFeedback } from "@/services/feedbackService";

const formatDate = (value: string) =>
    new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });

/** The student's own feedback, newest first, each with its reply. */
export default function MyFeedbackList({ items, labels }: { items: MyFeedback[]; labels: Record<FeedbackCategory, string> }) {
    if (items.length === 0) {
        return (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-10 text-center text-sm text-gray-500">
                আপনি এখনো কোনো ফিডব্যাক দেননি।
            </div>
        );
    }
    return (
        <div className="space-y-4">
            {items.map((f) => (
                <div key={f.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="px-3 py-1 bg-gray-100 text-gray-700 text-xs font-semibold rounded-full">{labels[f.category]}</span>
                        <span className="text-sm text-yellow-500" aria-label={`${f.rating}/5`}>{"★".repeat(f.rating)}</span>
                        <span className="text-xs text-gray-500">{formatDate(f.createdAt)}</span>
                        {f.isNewReply && (
                            <span className="px-2.5 py-1 bg-red-50 text-red-600 text-xs font-bold rounded-full">নতুন রিপ্লাই</span>
                        )}
                    </div>
                    {f.formTitle && <p className="text-xs font-semibold text-emerald-700">ফর্ম: {f.formTitle}</p>}
                    <p className="text-sm text-gray-900 leading-relaxed whitespace-pre-wrap break-words">{f.message}</p>
                    <AttachmentList feedbackId={f.id} attachments={f.attachments} />
                    {f.replyText ? (
                        <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4">
                            <div className="flex flex-wrap items-center gap-x-3 mb-1.5 text-xs">
                                <span className="font-bold text-emerald-700">↩ কর্তৃপক্ষের রিপ্লাই</span>
                                {f.repliedAt && <span className="text-gray-500">{formatDate(f.repliedAt)}</span>}
                            </div>
                            <p className="text-sm text-gray-900 leading-relaxed whitespace-pre-wrap break-words">{f.replyText}</p>
                        </div>
                    ) : (
                        <p className="text-xs text-gray-500">এখনো রিপ্লাই আসেনি।</p>
                    )}
                </div>
            ))}
        </div>
    );
}
