// Browser side of resumable uploads: uploadForm() replaces
// fetch(url, { method: "POST", body: formData }) for anything carrying files.
// See shared.ts for why files travel in pieces.

import { CHUNK_URL, MAX_CHUNK_BYTES, encodeFileRef } from "./shared";

/** The connection kept failing. Sending the same File again continues where it stopped. */
export class UploadNetworkError extends Error {
    constructor() {
        super("ইন্টারনেট সংযোগ দুর্বল বা বিচ্ছিন্ন, তাই আপলোড শেষ হয়নি। সংযোগ দেখে আবার চাপুন — যতটুকু আপলোড হয়েছে সেখান থেকেই চলবে।");
    }
}

/** The browser could not read the file itself, so retrying cannot help. */
export class UnreadableFileError extends Error {
    constructor(name: string) {
        super(`"${name}" ফাইলটি পড়া যাচ্ছে না। ফাইলটি মুছে বা বদলে গিয়ে থাকতে পারে, অথবা Google Drive-এ আছে। আগে ডিভাইসে ডাউনলোড করে আবার সিলেক্ট করুন।`);
    }
}

export interface UploadOptions {
    method?: "POST" | "PUT";
    /** 0–1 across all files of the form. */
    onProgress?: (fraction: number) => void;
    /** true while waiting to retry after a dropped connection. */
    onReconnecting?: (waiting: boolean) => void;
    /** Resend the final request when its answer is lost. Only for routes where a repeat is harmless. */
    retryFinal?: boolean;
}

const START_CHUNK = 256 * 1024;
const MIN_CHUNK = 32 * 1024;
/** Must stay below the proxy's 60-second cut-off. */
const CHUNK_TIMEOUT_MS = 45_000;
const FINAL_TIMEOUT_MS = 5 * 60_000;
/** Give up after this long without a single piece getting through. */
const STALL_LIMIT_MS = 3 * 60_000;
const FINAL_RETRIES = 4;

/** Worth retrying. 404/502/503/504 are what the proxy answers while a new version is starting. */
const RETRY_STATUS = new Set([404, 408, 425, 429, 500, 502, 503, 504]);

interface Sent {
    status: number;
    text: string;
}

class ConnectionError extends Error {}

function send(
    method: string,
    url: string,
    body: XMLHttpRequestBodyInit,
    timeout: number,
    onLoaded?: (bytes: number) => void
): Promise<Sent> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
        xhr.timeout = timeout;
        if (onLoaded) xhr.upload.onprogress = (e) => onLoaded(e.loaded);
        xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
        xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new ConnectionError());
        xhr.send(body);
    });
}

const parse = (text: string): Record<string, unknown> => {
    try {
        return (JSON.parse(text) as Record<string, unknown>) ?? {};
    } catch {
        return {};
    }
};

const toResponse = (r: Sent) =>
    new Response(r.text || null, { status: r.status, headers: { "Content-Type": "application/json" } });

/** Waits 1, 2, 4, 8, 10, 10… seconds, less if the device comes back online meanwhile. */
function backoff(attempt: number): Promise<void> {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            window.removeEventListener("online", done);
            resolve();
        };
        const timer = setTimeout(done, Math.min(1000 * 2 ** (attempt - 1), 10_000));
        window.addEventListener("online", done);
    });
}

async function readBytes(file: File, from: number, to: number): Promise<ArrayBuffer> {
    try {
        return await file.slice(from, to).arrayBuffer();
    } catch {
        throw new UnreadableFileError(file.name);
    }
}

const newId = (): string =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`.padEnd(16, "0");

/** Where each File stands, so pressing the button again resumes instead of restarting. */
const progressOf = new WeakMap<File, { id: string; offset: number }>();

/** Sends one file in pieces. Resolves to the upload id, or to the server's refusal. */
async function sendInPieces(file: File, onBytes: (sent: number) => void, options: UploadOptions): Promise<string | Response> {
    let state = progressOf.get(file);
    if (!state) progressOf.set(file, (state = { id: newId(), offset: 0 }));

    let chunk = START_CHUNK;
    let failures = 0;
    let lastProgressAt = Date.now();

    while (state.offset < file.size) {
        const offset = state.offset;
        const end = Math.min(offset + chunk, file.size);
        const bytes = await readBytes(file, offset, end);
        const startedAt = Date.now();

        const result = await send(
            "PUT",
            `${CHUNK_URL}?id=${state.id}&offset=${offset}&length=${end - offset}`,
            new Blob([bytes], { type: "application/octet-stream" }),
            CHUNK_TIMEOUT_MS,
            (loaded) => onBytes(offset + Math.min(loaded, end - offset))
        ).catch((error) => {
            if (error instanceof ConnectionError) return null;
            throw error;
        });

        const received = result && (result.status === 200 || result.status === 409) ? Number(parse(result.text).received) : NaN;
        if (Number.isInteger(received) && received >= 0) {
            state.offset = Math.min(received, file.size);
            onBytes(state.offset);
        }

        if (state.offset > offset) {
            failures = 0;
            lastProgressAt = Date.now();
            options.onReconnecting?.(false);
            // Fast connections get bigger pieces, slow ones smaller.
            const took = lastProgressAt - startedAt;
            if (took < 4_000) chunk = Math.min(chunk * 2, MAX_CHUNK_BYTES);
            else if (took > 20_000) chunk = Math.max(chunk / 2, MIN_CHUNK);
            continue;
        }

        if (result && result.status !== 200 && result.status !== 409 && !RETRY_STATUS.has(result.status)) {
            return toResponse(result);
        }
        if (Date.now() - lastProgressAt > STALL_LIMIT_MS) throw new UploadNetworkError();
        failures++;
        chunk = Math.max(chunk / 4, MIN_CHUNK);
        onBytes(state.offset);
        options.onReconnecting?.(true);
        await backoff(failures);
    }
    options.onReconnecting?.(false);
    return state.id;
}

/**
 * Sends a form whose files may be large, and answers with a Response like
 * fetch does. Throws UploadNetworkError or UnreadableFileError.
 */
export async function uploadForm(url: string, form: FormData, options: UploadOptions = {}): Promise<Response> {
    const entries = [...form.entries()];
    const files = entries.map(([, v]) => v).filter((v): v is File => v instanceof File);
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0) || 1;
    const inPieces = totalBytes > START_CHUNK;

    const body = new FormData();
    const usedIds: string[] = [];
    let doneBytes = 0;

    for (const [key, value] of entries) {
        if (!(value instanceof File)) {
            body.append(key, value);
        } else if (!inPieces || value.size === 0) {
            // Read now, so an unreadable file isn't mistaken for a network error.
            body.append(key, new File([await readBytes(value, 0, value.size)], value.name, { type: value.type }));
        } else {
            const before = doneBytes;
            const sent = await sendInPieces(value, (n) => options.onProgress?.(Math.min((before + n) / totalBytes, 1)), options);
            if (typeof sent !== "string") return sent;
            usedIds.push(sent);
            body.append(key, encodeFileRef({ id: sent, name: value.name, size: value.size, type: value.type }));
            doneBytes += value.size;
        }
    }
    if (options.retryFinal) body.append("requestId", newId());

    for (let attempt = 1; ; attempt++) {
        let result: Sent | null = null;
        try {
            result = await send(options.method ?? "POST", url, body, FINAL_TIMEOUT_MS);
        } catch (error) {
            if (!(error instanceof ConnectionError)) throw error;
        }
        const failed = !result || [502, 503, 504].includes(result.status);
        if (failed && options.retryFinal && attempt <= FINAL_RETRIES) {
            options.onReconnecting?.(true);
            await backoff(attempt);
            continue;
        }
        options.onReconnecting?.(false);
        if (!result) throw new UploadNetworkError();

        if (result.status >= 200 && result.status < 300) {
            options.onProgress?.(1);
            for (const id of usedIds) void fetch(`${CHUNK_URL}?id=${id}`, { method: "DELETE" }).catch(() => {});
        }
        // Used up, or refused by the server: a later attempt starts afresh.
        if (result.status < 500) files.forEach((f) => progressOf.delete(f));
        return toResponse(result);
    }
}

/** The { error } message of a failed response, whatever the server or proxy sent. */
export async function errorMessage(res: Response, fallback: string): Promise<string> {
    const { error } = parse(await res.text().catch(() => ""));
    return typeof error === "string" && error ? error : fallback;
}
