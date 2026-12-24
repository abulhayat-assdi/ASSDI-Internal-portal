import "server-only";
import path from "path";
import { mkdir, open, readFile, readdir, rm, stat } from "fs/promises";
import { getStorageBase } from "@/lib/fileAccess";
import { MAX_UPLOAD_BYTES, decodeFileRef } from "./shared";

/** Half-received files. Never served: see the tmp-uploads rule in lib/fileAccess. */
export const TMP_UPLOADS_DIR = "tmp-uploads";

/** An interrupted upload can be continued for this long. */
const PART_TTL_MS = 6 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 30 * 60 * 1000;
/** Unfinished files one account may hold; past it the oldest are dropped. */
const MAX_USER_PARTS_BYTES = 4 * MAX_UPLOAD_BYTES;
/** Most file data one request may pull in through references. */
const MAX_FORM_BYTES = 2 * MAX_UPLOAD_BYTES;

export class UploadIncompleteError extends Error {
    constructor() {
        super("ফাইলটি সম্পূর্ণভাবে সার্ভারে পৌঁছায়নি। আবার চেষ্টা করুন।");
    }
}

function userDir(userId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(userId)) throw new Error("Invalid user id");
    return path.join(getStorageBase(), TMP_UPLOADS_DIR, userId);
}

const partPath = (userId: string, id: string) => path.join(userDir(userId), `${id}.part`);

const sizeOf = async (file: string): Promise<number> => (await stat(file).catch(() => null))?.size ?? 0;

async function listParts(dir: string) {
    const names = await readdir(dir).catch(() => [] as string[]);
    const parts = await Promise.all(
        names.map(async (name) => {
            const file = path.join(dir, name);
            const s = await stat(file).catch(() => null);
            return s?.isFile() ? { file, size: s.size, mtime: s.mtimeMs } : null;
        })
    );
    return parts.filter((p) => p !== null);
}

let lastSweep = 0;

/** Drops abandoned uploads, at most once every SWEEP_EVERY_MS. */
async function sweepOldParts(): Promise<void> {
    const now = Date.now();
    if (now - lastSweep < SWEEP_EVERY_MS) return;
    lastSweep = now;
    const base = path.join(getStorageBase(), TMP_UPLOADS_DIR);
    for (const user of await readdir(base).catch(() => [] as string[])) {
        for (const part of await listParts(path.join(base, user))) {
            if (now - part.mtime > PART_TTL_MS) await rm(part.file, { force: true });
        }
    }
}

async function makeRoom(userId: string, incoming: number): Promise<void> {
    const parts = (await listParts(userDir(userId))).sort((a, b) => a.mtime - b.mtime);
    let used = parts.reduce((sum, p) => sum + p.size, 0);
    for (const part of parts) {
        if (used + incoming <= MAX_USER_PARTS_BYTES) return;
        await rm(part.file, { force: true });
        used -= part.size;
    }
}

/**
 * Stores one piece at its offset and returns how many bytes are held now.
 *
 * Sending the same piece twice is harmless (same bytes, same place), so the
 * browser may simply retry when it never saw the answer. A piece that would
 * leave a gap is not written; `received` then says where to continue from.
 */
export async function saveChunk(
    userId: string,
    id: string,
    offset: number,
    data: Buffer
): Promise<{ stored: boolean; received: number }> {
    const file = partPath(userId, id);

    if (offset === 0) {
        void sweepOldParts().catch((e) => console.error("[uploads] sweep failed:", e));
        await mkdir(path.dirname(file), { recursive: true });
        await makeRoom(userId, data.length);
        // Created without truncating, so a repeated first piece keeps later ones.
        await (await open(file, "a")).close();
    }

    const held = await sizeOf(file);
    if (offset > held) return { stored: false, received: held };

    const handle = await open(file, "r+");
    try {
        await handle.write(data, 0, data.length, offset);
        return { stored: true, received: (await handle.stat()).size };
    } finally {
        await handle.close();
    }
}

export async function discardUpload(userId: string, id: string): Promise<void> {
    await rm(partPath(userId, id), { force: true });
}

/**
 * request.formData(), with files that were sent in pieces put back in place.
 * Plain multipart requests pass through unchanged. References only ever
 * resolve inside the caller's own folder.
 */
export async function readUploadForm(request: Request, userId: string): Promise<FormData> {
    const form = await request.formData();
    const entries = [...form.entries()].map(([key, value]) => ({ key, value, ref: decodeFileRef(value) }));
    const total = entries.reduce((sum, e) => sum + (e.ref?.size ?? 0), 0);
    if (total === 0) return form;
    if (total > MAX_FORM_BYTES) throw new UploadIncompleteError();

    const out = new FormData();
    for (const { key, value, ref } of entries) {
        if (!ref) {
            out.append(key, value);
            continue;
        }
        const bytes = await readFile(partPath(userId, ref.id)).catch(() => null);
        if (!bytes || bytes.length !== ref.size) throw new UploadIncompleteError();
        out.append(key, new File([new Uint8Array(bytes)], ref.name, { type: ref.type }));
    }
    return out;
}

const recent = new Map<string, Promise<unknown>>();

/**
 * Runs `fn` once per key and gives repeats the same result for ten minutes, so
 * a request retried after a lost answer doesn't store the file twice. Failures
 * are not remembered. In-process, like lib/rateLimit: the portal is one container.
 */
export function oncePerRequest<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = recent.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const run = fn();
    recent.set(key, run);
    run.then(
        () => setTimeout(() => recent.delete(key), 10 * 60 * 1000).unref?.(),
        () => recent.delete(key)
    );
    return run;
}
