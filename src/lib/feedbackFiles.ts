// Rules for files attached to feedback, shared by the student form and the server.

export const MAX_FEEDBACK_FILES = 3;
export const MAX_FEEDBACK_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FEEDBACK_REPLY_LENGTH = 5000;

export const FEEDBACK_FILE_TYPES: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".zip": "application/zip",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
};

export const FEEDBACK_FILE_ACCEPT = Object.keys(FEEDBACK_FILE_TYPES).join(",");

export function fileExtension(name: string): string {
    return (/\.[^./\\]+$/.exec(name)?.[0] ?? "").toLowerCase();
}

/** Bengali error for the student, or null when the file may be attached. */
export function checkFeedbackFile(file: { name: string; size: number }): string | null {
    if (!FEEDBACK_FILE_TYPES[fileExtension(file.name)]) {
        return `"${file.name}" — এই ধরনের ফাইল দেওয়া যাবে না। ছবি, PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP, MP3, MP4 বা WEBM দিন।`;
    }
    if (file.size <= 0) return `"${file.name}" ফাইলটি খালি।`;
    if (file.size > MAX_FEEDBACK_FILE_BYTES) return `"${file.name}" ৫ MB-এর বেশি। সর্বোচ্চ ৫ MB পর্যন্ত ফাইল দেওয়া যাবে।`;
    return null;
}

/** What the browser gets: never the path on disk. */
export interface FeedbackAttachment {
    id: string;
    name: string;
    mimeType: string;
    size: number;
}

export interface StoredFeedbackAttachment extends FeedbackAttachment {
    storedPath: string;
}

export function parseAttachments(value: unknown): StoredFeedbackAttachment[] {
    if (!Array.isArray(value)) return [];
    return value.filter(
        (a): a is StoredFeedbackAttachment =>
            !!a && typeof a.id === "string" && typeof a.name === "string" && typeof a.storedPath === "string"
    );
}

/** For the student who sent them and for super admins: original file names. */
export function ownAttachments(value: unknown): FeedbackAttachment[] {
    return parseAttachments(value).map(({ id, name, mimeType, size }) => ({ id, name, mimeType, size }));
}

/**
 * For teachers/admins. Students often name files after themselves
 * ("Rahim_Roll_12.pdf"), which would break the promise that staff never see
 * who wrote the feedback, so the original name is replaced.
 */
export function anonymousAttachments(value: unknown): FeedbackAttachment[] {
    return ownAttachments(value).map((a, i) => ({ ...a, name: `Attachment-${i + 1}${fileExtension(a.name)}` }));
}
