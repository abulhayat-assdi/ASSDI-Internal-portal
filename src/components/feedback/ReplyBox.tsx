"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { useConfirm } from "@/contexts/ConfirmContext";
import { MAX_FEEDBACK_REPLY_LENGTH } from "@/lib/feedbackFiles";
import * as feedbackService from "@/services/feedbackService";

interface Props {
    feedback: feedbackService.Feedback;
    formatDate: (value: string) => string;
    onChange: (patch: Partial<feedbackService.Feedback>) => void;
}

/** The staff reply under one feedback: write, edit or delete it. */
export default function ReplyBox({ feedback, formatDate, onChange }: Props) {
    const confirm = useConfirm();
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);

    const open = () => {
        setText(feedback.replyText ?? "");
        setEditing(true);
    };

    const save = async () => {
        setBusy(true);
        try {
            onChange(await feedbackService.saveFeedbackReply(feedback.id, text));
            setEditing(false);
            toast.success(feedback.replyText ? "Reply updated." : "Reply sent.");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Failed to send the reply.");
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        const ok = await confirm({ message: "Delete this reply? The student will no longer see it.", variant: "danger" });
        if (!ok) return;
        setBusy(true);
        try {
            await feedbackService.deleteFeedbackReply(feedback.id);
            onChange({ replyText: null, repliedAt: null, repliedByName: null });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Failed to delete the reply.");
        } finally {
            setBusy(false);
        }
    };

    if (editing) {
        return (
            <div className="mb-4 space-y-3">
                <label className="block text-sm font-semibold text-gray-700" htmlFor={`reply-${feedback.id}`}>
                    Reply to the student
                </label>
                <textarea
                    id={`reply-${feedback.id}`}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={3}
                    maxLength={MAX_FEEDBACK_REPLY_LENGTH}
                    autoFocus
                    placeholder="Write your reply..."
                    className="w-full p-3 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#059669]"
                />
                <div className="flex items-center gap-3">
                    <button
                        onClick={save}
                        disabled={busy || !text.trim() || text.trim() === feedback.replyText}
                        className="px-4 py-2 bg-[#059669] text-white text-sm font-semibold rounded-lg hover:bg-[#10b981] transition-colors disabled:opacity-60"
                    >
                        {busy ? "Saving..." : feedback.replyText ? "Update Reply" : "Send Reply"}
                    </button>
                    <button
                        onClick={() => setEditing(false)}
                        disabled={busy}
                        className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-semibold rounded-lg hover:bg-gray-200 transition-colors"
                    >
                        Cancel
                    </button>
                </div>
            </div>
        );
    }

    if (!feedback.replyText) {
        return (
            <button
                onClick={open}
                className="mb-4 px-4 py-2 border border-[#059669] text-[#059669] text-sm font-semibold rounded-lg hover:bg-emerald-50 transition-colors"
            >
                ↩ Reply
            </button>
        );
    }

    return (
        <div className="mb-4 bg-emerald-50 border border-emerald-100 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2 text-xs text-gray-500">
                <span className="font-bold text-emerald-700">↩ Reply{feedback.repliedByName ? ` by ${feedback.repliedByName}` : ""}</span>
                {feedback.repliedAt && <span>{formatDate(feedback.repliedAt)}</span>}
                <span className="ml-auto flex gap-3">
                    <button onClick={open} disabled={busy} className="font-semibold text-emerald-700 hover:underline">Edit</button>
                    <button onClick={remove} disabled={busy} className="font-semibold text-red-600 hover:underline">Delete reply</button>
                </span>
            </div>
            <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap break-words">{feedback.replyText}</p>
        </div>
    );
}
