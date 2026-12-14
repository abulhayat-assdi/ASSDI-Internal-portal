"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Mail, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { noticeBoardApi } from "@/components/noticeBoard/api";
import type { NoticeEventDTO } from "@/lib/noticeBoard/types";
import { EditorModal, Spinner, btnDanger, btnSecondary, errMsg, inputCls, labelCls } from "./shared";

export interface CancelMeetingModalProps {
    open: boolean;
    onClose(): void;
    onDone(event: NoticeEventDTO): void;
    eventId: string;
    eventTitle: string;
}

export function CancelMeetingModal({ open, onClose, onDone, eventId, eventTitle }: CancelMeetingModalProps) {
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (open) {
            setReason("");
            setError("");
        }
    }, [open, eventId]);

    const submit = async () => {
        const r = reason.trim();
        if (!r) {
            setError("বাতিলের কারণ লিখুন।");
            return;
        }
        if (r.length > 1000) {
            setError("কারণ ১০০০ অক্ষরের মধ্যে রাখুন।");
            return;
        }
        setSaving(true);
        try {
            const { event } = await noticeBoardApi.cancel(eventId, r);
            toast.success("মিটিং বাতিল করা হয়েছে");
            onDone(event);
        } catch (e) {
            toast.error(errMsg(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <EditorModal
            open={open}
            onClose={saving ? () => undefined : onClose}
            title="মিটিং বাতিল করুন"
            subtitle={eventTitle}
            size="md"
            footer={
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <button type="button" className={btnSecondary} onClick={onClose} disabled={saving}>
                        ফিরে যান
                    </button>
                    <button type="button" className={btnDanger} onClick={submit} disabled={saving}>
                        {saving ? <Spinner /> : <XCircle className="w-4 h-4" />}
                        বাতিল নিশ্চিত করুন
                    </button>
                </div>
            }
        >
            <div className="space-y-4">
                <div>
                    <label className={labelCls}>
                        বাতিলের কারণ <span className="text-red-500">*</span>
                    </label>
                    <textarea
                        autoFocus
                        rows={4}
                        maxLength={1000}
                        className={cn(inputCls, "resize-y", error && "border-red-400")}
                        value={reason}
                        onChange={(e) => {
                            setReason(e.target.value);
                            if (error) setError("");
                        }}
                        placeholder="যেমন: প্রধান অতিথি উপস্থিত থাকতে পারছেন না, পরে নতুন তারিখ জানানো হবে।"
                    />
                    {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
                </div>
                <p className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    <Mail className="w-4 h-4 shrink-0 text-slate-400" />
                    এই প্রোগ্রামে ইমেইল চালু থাকলে সব প্রাপককে বাতিলের খবর ও কারণ ইমেইলে জানানো হবে। মিটিংটি বোর্ডে &quot;বাতিল&quot; হিসেবে থেকে যাবে।
                </p>
            </div>
        </EditorModal>
    );
}

export default CancelMeetingModal;
