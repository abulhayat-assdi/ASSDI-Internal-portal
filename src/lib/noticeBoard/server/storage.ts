import "server-only";
import path from "path";
import { randomUUID } from "crypto";
import { mkdir, readdir, stat, unlink, writeFile } from "fs/promises";
import type { Prisma } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import { getStorageBase, normalizeStoredPath, resolveStoredFile } from "@/lib/fileAccess";
import { verifyFileSignature } from "@/lib/uploadGuard";
import type { UploadedFileDTO } from "../types";
import { badRequest } from "./errors";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const ALLOWED_ATTACHMENT_TYPES: Record<string, string> = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function storagePrefix(courseId: string): string {
    return `notice-board/${courseId}/`;
}

/** ASCII-only, filesystem-safe version of a file name (the original is kept in the DB). */
export function safeFileName(original: string): string {
    const ext = path.extname(original).toLowerCase();
    const stem = path
        .basename(original, path.extname(original))
        .normalize("NFKD")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .replace(/^[._]+|_+$/g, "")
        .slice(0, 60);
    return `${stem || "file"}${ext}`;
}

/** Validates and writes an uploaded file under notice-board/<courseId>/. */
export async function saveAttachmentFile(courseId: string, file: File): Promise<UploadedFileDTO> {
    const originalName = (file.name || "file").slice(0, 255);
    const ext = path.extname(originalName).toLowerCase();
    const mimeType = ALLOWED_ATTACHMENT_TYPES[ext];
    if (!mimeType) throw badRequest("Only PDF, image (JPG/PNG/WebP), Word or Excel files are allowed.");
    if (file.size <= 0) throw badRequest("The file is empty.");
    if (file.size > MAX_ATTACHMENT_BYTES) throw badRequest("The file is larger than 10 MB.");

    const buffer = Buffer.from(await file.arrayBuffer());
    const signatureError = verifyFileSignature(buffer, originalName);
    if (signatureError) throw badRequest("The file type doesn't match its extension.");

    const relative = `${storagePrefix(courseId)}${randomUUID()}-${safeFileName(originalName)}`;
    const base = getStorageBase();
    const absolute = path.resolve(base, relative);
    if (!absolute.startsWith(base + path.sep)) throw badRequest("Invalid file name.");
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, buffer);

    return { fileName: originalName, storedPath: relative, mimeType, size: buffer.length };
}

/**
 * Checks files the client claims it uploaded: path must be ours (this course's
 * notice-board folder) and exist on disk. Returns cleaned rows with real sizes.
 */
export async function verifyUploadedFiles(courseId: string, files: UploadedFileDTO[] | undefined): Promise<UploadedFileDTO[]> {
    if (!files?.length) return [];
    const out: UploadedFileDTO[] = [];
    for (const f of files) {
        const normalized = normalizeStoredPath(f.storedPath);
        if (!normalized || !normalized.startsWith(storagePrefix(courseId))) throw badRequest("Invalid attached file.");
        const resolved = await resolveStoredFile(normalized);
        if (!resolved) throw badRequest(`"${f.fileName}" was not found. Please upload it again.`);
        const ext = path.extname(normalized).toLowerCase();
        out.push({
            fileName: f.fileName.trim().slice(0, 255) || path.basename(normalized),
            storedPath: normalized,
            mimeType: ALLOWED_ATTACHMENT_TYPES[ext] ?? "application/octet-stream",
            size: resolved.size,
        });
    }
    return out;
}

/** After rows are deleted: removes files no remaining attachment row points to. Best effort. */
export async function removeOrphanFiles(
    tx: Prisma.TransactionClient,
    courseId: string,
    storedPaths: string[],
): Promise<string[]> {
    const unique = [...new Set(storedPaths)];
    if (!unique.length) return [];
    const still = await tx.noticeEventAttachment.findMany({
        where: { courseId, storedPath: { in: unique } },
        select: { storedPath: true },
    });
    const keep = new Set(still.map((s) => s.storedPath));
    return unique.filter((p) => !keep.has(p));
}

export async function unlinkStoredFiles(paths: string[]): Promise<void> {
    for (const p of paths) {
        const normalized = normalizeStoredPath(p);
        if (!normalized || !normalized.startsWith("notice-board/")) continue;
        const resolved = await resolveStoredFile(normalized);
        if (!resolved) continue;
        await unlink(resolved.absolutePath).catch((err) => console.warn("[notice-board] unlink failed:", err?.message ?? err));
    }
}

/** Uploads with no attachment row are kept this long (the form may still be open). */
export const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
let lastSweepAt = 0;

/**
 * Deletes files under notice-board/<courseId>/ that no attachment row points to
 * and that are older than PENDING_UPLOAD_TTL_MS — uploads from a form that was
 * cancelled or never saved. Runs at most every 6 hours; never throws.
 */
export async function sweepOrphanUploads(now = Date.now()): Promise<number> {
    if (now - lastSweepAt < 6 * 60 * 60 * 1000) return 0;
    lastSweepAt = now;
    let removed = 0;
    try {
        const root = path.resolve(getStorageBase(), "notice-board");
        const courseDirs = await readdir(root, { withFileTypes: true }).catch(() => []);
        for (const dir of courseDirs) {
            if (!dir.isDirectory()) continue;
            const courseId = dir.name;
            const names = await readdir(path.join(root, courseId)).catch(() => [] as string[]);
            const old: string[] = [];
            for (const name of names) {
                const st = await stat(path.join(root, courseId, name)).catch(() => null);
                if (st?.isFile() && now - st.mtimeMs > PENDING_UPLOAD_TTL_MS) old.push(`${storagePrefix(courseId)}${name}`);
            }
            if (!old.length) continue;
            const used = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
                tx.noticeEventAttachment.findMany({ where: { courseId, storedPath: { in: old } }, select: { storedPath: true } }),
            );
            const keep = new Set(used.map((u) => u.storedPath));
            const orphans = old.filter((p) => !keep.has(p));
            await unlinkStoredFiles(orphans);
            removed += orphans.length;
        }
    } catch (error) {
        console.error("[notice-board] orphan upload sweep failed:", error instanceof Error ? error.message : error);
    }
    return removed;
}
