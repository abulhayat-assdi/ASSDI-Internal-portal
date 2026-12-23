import "server-only";
import path from "path";
import { randomUUID } from "crypto";
import { mkdir, unlink, writeFile } from "fs/promises";
import { getStorageBase, normalizeStoredPath, resolveStoredFile } from "./fileAccess";
import { verifyFileSignature } from "./uploadGuard";
import {
    checkFeedbackFile,
    FEEDBACK_FILE_TYPES,
    fileExtension,
    parseAttachments,
    type StoredFeedbackAttachment,
} from "./feedbackFiles";

/** A problem with the student's file; the message is safe to show them. */
export class FeedbackFileError extends Error {}

/** The path carries the course only, never the student: feedback is anonymous to staff. */
export function feedbackStoragePrefix(courseId: string): string {
    return `feedback/${courseId}/`;
}

/** Validates every file before writing any, so a bad one leaves nothing on disk. */
export async function saveFeedbackFiles(courseId: string, files: File[]): Promise<StoredFeedbackAttachment[]> {
    const ready: { buffer: Buffer; attachment: StoredFeedbackAttachment }[] = [];
    for (const file of files) {
        const problem = checkFeedbackFile(file);
        if (problem) throw new FeedbackFileError(problem);
        const ext = fileExtension(file.name);
        const buffer = Buffer.from(await file.arrayBuffer());
        const isText = ext === ".txt" || ext === ".csv";
        if (verifyFileSignature(buffer, file.name) || (isText && buffer.subarray(0, 8192).includes(0))) {
            throw new FeedbackFileError(`"${file.name}" ফাইলটি আসলে ${ext} ফাইল নয় অথবা নষ্ট। অন্য ফাইল দিন।`);
        }
        const id = randomUUID();
        ready.push({
            buffer,
            attachment: {
                id,
                name: file.name.slice(-200),
                storedPath: `${feedbackStoragePrefix(courseId)}${id}${ext}`,
                mimeType: FEEDBACK_FILE_TYPES[ext],
                size: buffer.length,
            },
        });
    }

    const written: StoredFeedbackAttachment[] = [];
    try {
        for (const { buffer, attachment } of ready) {
            const absolute = path.resolve(getStorageBase(), attachment.storedPath);
            await mkdir(path.dirname(absolute), { recursive: true });
            written.push(attachment);
            await writeFile(absolute, buffer);
        }
    } catch (error) {
        await removeFeedbackFiles(written);
        throw error;
    }
    return written;
}

/** Disk paths from a row's `attachments` column, limited to the feedback folder. */
export function feedbackFilePaths(attachments: unknown): string[] {
    return parseAttachments(attachments)
        .map((a) => normalizeStoredPath(a.storedPath))
        .filter((p): p is string => !!p && p.startsWith("feedback/"));
}

/** Best effort. Call after the rows are gone (committed). */
export async function removeFeedbackFiles(attachments: unknown): Promise<void> {
    for (const p of feedbackFilePaths(attachments)) {
        try {
            const file = await resolveStoredFile(p);
            if (file) await unlink(file.absolutePath);
        } catch (error) {
            console.warn("[Feedback] could not remove a file:", error);
        }
    }
}
