import type { FeedbackAttachment } from "@/lib/feedbackFiles";

export const formatFileSize = (bytes: number): string =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Files attached to one feedback: image previews and file chips, each opening in a new tab. */
export default function AttachmentList({ feedbackId, attachments }: { feedbackId: string; attachments: FeedbackAttachment[] }) {
    if (!attachments?.length) return null;
    return (
        <div className="flex flex-wrap gap-3">
            {attachments.map((a) => {
                const href = `/api/feedback/${feedbackId}/attachments/${a.id}`;
                const isImage = a.mimeType.startsWith("image/");
                return (
                    <a
                        key={a.id}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={a.name}
                        className="flex items-center gap-3 max-w-full pr-3 border border-gray-200 rounded-xl bg-white overflow-hidden hover:border-[#059669] transition-colors"
                    >
                        {isImage ? (
                            // eslint-disable-next-line @next/next/no-img-element -- private file, must not go through the image optimizer
                            <img src={href} alt={a.name} loading="lazy" className="w-16 h-16 object-cover bg-gray-100 flex-shrink-0" />
                        ) : (
                            <span className="w-16 h-16 flex items-center justify-center bg-gray-100 text-2xl flex-shrink-0" aria-hidden>📎</span>
                        )}
                        <span className="min-w-0">
                            <span className="block text-sm font-semibold text-gray-800 truncate max-w-[180px]">{a.name}</span>
                            <span className="block text-xs text-gray-500">{formatFileSize(a.size)}</span>
                        </span>
                    </a>
                );
            })}
        </div>
    );
}
