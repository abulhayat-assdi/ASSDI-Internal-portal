// Resumable uploads, shared by the browser (client.ts) and the API (server.ts).
//
// The reverse proxy (Traefik) cuts any request whose body takes longer than 60
// seconds to arrive, so on a slow connection a file sent in one request can
// never get through. Files are therefore sent in small pieces to
// /api/storage/chunk first; the real request then carries a short reference in
// the file's place, which the route swaps back for the file.

/** Largest file any upload route accepts. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
/** Largest single piece. */
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024;

export const CHUNK_URL = "/api/storage/chunk";

const REF_PREFIX = "__chunked_upload__:";

export interface ChunkedFileRef {
    id: string;
    name: string;
    size: number;
    type: string;
}

export const isUploadId = (id: unknown): id is string =>
    typeof id === "string" && /^[A-Za-z0-9-]{16,64}$/.test(id);

export const encodeFileRef = (ref: ChunkedFileRef): string => REF_PREFIX + JSON.stringify(ref);

/** The reference held by a form field, or null when it is ordinary text. */
export function decodeFileRef(value: unknown): ChunkedFileRef | null {
    if (typeof value !== "string" || !value.startsWith(REF_PREFIX)) return null;
    try {
        const ref = JSON.parse(value.slice(REF_PREFIX.length)) as ChunkedFileRef;
        const valid =
            isUploadId(ref.id) &&
            typeof ref.name === "string" &&
            typeof ref.type === "string" &&
            Number.isInteger(ref.size) &&
            ref.size > 0 &&
            ref.size <= MAX_UPLOAD_BYTES;
        return valid ? ref : null;
    } catch {
        return null;
    }
}
