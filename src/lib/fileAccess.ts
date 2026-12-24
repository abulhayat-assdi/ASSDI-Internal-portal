import "server-only";
import path from "path";
import { stat } from "fs/promises";
import { withCourseContext } from "./db";
import type { JWTPayload } from "./auth";

/**
 * Central authorization + path resolution for every stored file.
 *
 * Uploads land on disk under a single storage base (a Docker volume in
 * production, ./public in local dev) and are served back through several
 * routes: /api/uploads/[...path], /api/file, /api/serve-image and
 * /api/storage/delete. Each of those used to carry its own ad-hoc traversal
 * and ownership checks, which disagreed with each other. They now all go
 * through this module so a path is normalized *before* any ownership rule is
 * applied to it — the ordering the old checks got wrong, letting
 * `resources/../homework/<victim>/f.pdf` slip past a `startsWith("homework/")`
 * test and be served to anyone.
 */

/** Where uploads are written. Mirrors the getStorageBase() in the upload routes. */
export function getStorageBase(): string {
    const configured = process.env.LOCAL_STORAGE_PATH || process.env.UPLOAD_DIR;
    if (configured) {
        return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
    }
    return path.resolve(process.cwd(), "public");
}

/** The legacy base: files written before LOCAL_STORAGE_PATH existed live here. */
function getFallbackBase(): string {
    return path.resolve(process.cwd(), "public");
}

/**
 * Collapses a caller-supplied path into a canonical, relative, traversal-free
 * form (`a/b/c.pdf`). Returns null if it escapes the root or is empty, so a
 * caller can never turn `..` into an ownership-check bypass.
 */
export function normalizeStoredPath(input: string): string | null {
    if (!input) return null;

    // %2e%2e style encodings arrive already decoded via searchParams/params,
    // but a NUL byte would still truncate the path at the fs layer.
    if (input.includes("\0")) return null;

    const withoutQuery = input.split("?")[0].split("#")[0];
    const unprefixed = withoutQuery
        .replace(/\\/g, "/")
        .replace(/^\/+/, "")
        .replace(/^(api\/uploads\/|uploads\/|storage\/(public|private)\/)/, "");

    // path.posix.normalize resolves any `..` segments that survived above.
    const normalized = path.posix.normalize(unprefixed);
    if (!normalized || normalized === "." || normalized === "/") return null;
    if (normalized.startsWith("..") || normalized.startsWith("/")) return null;
    if (normalized.split("/").includes("..")) return null;

    return normalized;
}

/**
 * Prefixes that are genuinely public: site branding, instructor photos and
 * the shared CV template artwork. Everything else needs a session.
 */
const PUBLIC_PREFIXES = ["images/", "uploads/cv-templates/", "cv-templates/"];

/** Prefixes holding one student's private work, keyed by owner id. */
const OWNER_SCOPED_PREFIXES = ["uploads/homework/", "homework/"];

/** Students' own profile photos: `student-photos/<courseId>/<userId>/file`. */
export const STUDENT_PHOTOS_PREFIX = "student-photos/";

export function isPublicStoredPath(normalizedPath: string): boolean {
    return PUBLIC_PREFIXES.some((p) => normalizedPath.startsWith(p));
}

/** `uploads/homework/<ownerId>/file.pdf` → `<ownerId>`, else null. */
function ownerIdFor(normalizedPath: string): string | null {
    const prefix = OWNER_SCOPED_PREFIXES.find((p) => normalizedPath.startsWith(p));
    if (!prefix) return null;
    const ownerId = normalizedPath.slice(prefix.length).split("/")[0];
    return ownerId || null;
}

export type FileAccessDecision =
    | { allowed: true; isPublic: boolean }
    | { allowed: false; status: 401 | 403 };

/**
 * Decides whether `user` may read `normalizedPath`.
 *
 * - public prefixes: anyone,
 * - homework: the owning student, or staff belonging to the owner's course,
 * - anything else: any signed-in user.
 *
 * The last rule is deliberately coarse. Files outside homework carry no
 * course marker on disk, so this stops anonymous internet access but does not
 * yet isolate one course's resources from another's — tracked separately.
 */
export async function authorizeFileRead(
    normalizedPath: string,
    user: JWTPayload | null
): Promise<FileAccessDecision> {
    // Incubation evidence is served only through its attachment-aware API.
    if (normalizedPath.startsWith("incubation/") || normalizedPath.startsWith("uploads/incubation/")) return { allowed: false, status: 403 };
    // Feedback files are served only through /api/feedback/[id]/attachments, which keeps the sender anonymous.
    if (normalizedPath.startsWith("feedback/") || normalizedPath.startsWith("uploads/feedback/")) return { allowed: false, status: 403 };
    // Half-received uploads (lib/uploads) are nobody's to read, only the server's.
    if (normalizedPath.startsWith("tmp-uploads/")) return { allowed: false, status: 403 };
    if (isPublicStoredPath(normalizedPath)) return { allowed: true, isPublic: true };

    if (!user) return { allowed: false, status: 401 };

    // Staff notice board files: staff of that course only (normally served via its attachments API).
    if (normalizedPath.startsWith("notice-board/") || normalizedPath.startsWith("uploads/notice-board/")) {
        const role = (user.role || "").toLowerCase();
        if (role === "super_admin") return { allowed: true, isPublic: false };
        const courseSegment = normalizedPath.replace(/^uploads\//, "").split("/")[1];
        const isStaff = role === "admin" || role === "teacher";
        return isStaff && user.courseId && courseSegment === user.courseId
            ? { allowed: true, isPublic: false }
            : { allowed: false, status: 403 };
    }

    // Profile photos: the student and the staff of their course.
    if (normalizedPath.startsWith(STUDENT_PHOTOS_PREFIX) || normalizedPath.startsWith(`uploads/${STUDENT_PHOTOS_PREFIX}`)) {
        const [, courseSegment, studentId] = normalizedPath.replace(/^uploads\//, "").split("/");
        const role = (user.role || "").toLowerCase();
        const isStaff = (role === "admin" || role === "teacher") && !!user.courseId && courseSegment === user.courseId;
        return role === "super_admin" || isStaff || studentId === user.id
            ? { allowed: true, isPublic: false }
            : { allowed: false, status: 403 };
    }

    const ownerId = ownerIdFor(normalizedPath);
    if (!ownerId) return { allowed: true, isPublic: false };

    if (user.id === ownerId) return { allowed: true, isPublic: false };

    const role = (user.role || "").toLowerCase();
    if (role === "super_admin") return { allowed: true, isPublic: false };
    if (role !== "admin" && role !== "teacher") return { allowed: false, status: 403 };

    // Staff may only reach homework belonging to a student in their own course.
    const owner = await withCourseContext(
        { courseId: user.courseId ?? null, isSuperAdmin: false },
        (tx) => tx.user.findUnique({ where: { id: ownerId }, select: { courseId: true } })
    ).catch(() => null);

    if (!owner || !user.courseId || owner.courseId !== user.courseId) {
        return { allowed: false, status: 403 };
    }
    return { allowed: true, isPublic: false };
}

/** Same rules as reading, plus: only staff and the owner may delete. */
export async function authorizeFileDelete(
    normalizedPath: string,
    user: JWTPayload | null
): Promise<FileAccessDecision> {
    if (normalizedPath.startsWith("incubation/") || normalizedPath.startsWith("uploads/incubation/")) return { allowed: false, status: 403 };
    if (normalizedPath.startsWith("feedback/") || normalizedPath.startsWith("uploads/feedback/")) return { allowed: false, status: 403 };
    if (normalizedPath.startsWith("tmp-uploads/")) return { allowed: false, status: 403 };
    if (!user) return { allowed: false, status: 401 };
    // Same people as reading: the student, or staff of their course.
    if (normalizedPath.startsWith(STUDENT_PHOTOS_PREFIX) || normalizedPath.startsWith(`uploads/${STUDENT_PHOTOS_PREFIX}`)) {
        return authorizeFileRead(normalizedPath, user);
    }

    const role = (user.role || "").toLowerCase();
    const isStaff = role === "admin" || role === "teacher" || role === "super_admin";
    const ownerId = ownerIdFor(normalizedPath);

    if (ownerId && user.id === ownerId) return { allowed: true, isPublic: false };
    if (!isStaff) return { allowed: false, status: 403 };

    // Staff deleting someone's homework still has to share their course.
    if (ownerId) return authorizeFileRead(normalizedPath, user);
    return { allowed: true, isPublic: false };
}

export interface ResolvedFile {
    absolutePath: string;
    size: number;
}

/**
 * Finds `normalizedPath` on disk under one of the allowed bases, re-checking
 * containment after resolution. Tries the storage volume first, then the
 * legacy public/ directory, with and without the `uploads/` prefix — the four
 * shapes the various upload routes have written over time.
 *
 * Async on purpose. This runs on every file, image and homework request, and
 * the synchronous `statSync` it used to call stalled the whole Node event
 * loop — up to four times per request, once per candidate path. On a single
 * process that is every other user's request waiting too.
 */
export async function resolveStoredFile(normalizedPath: string): Promise<ResolvedFile | null> {
    const bases = [getStorageBase(), getFallbackBase()];
    const relatives = [normalizedPath, `uploads/${normalizedPath}`];

    for (const base of bases) {
        for (const rel of relatives) {
            const absolutePath = path.resolve(base, rel);
            // Defence in depth: normalizeStoredPath already rejects traversal.
            if (absolutePath !== base && !absolutePath.startsWith(base + path.sep)) continue;
            try {
                const stats = await stat(absolutePath);
                if (stats.isFile()) return { absolutePath, size: stats.size };
            } catch {
                // Not here — try the next candidate.
            }
        }
    }
    return null;
}

const MIME_TYPES: Record<string, string> = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".markdown": "text/plain; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".zip": "application/zip",
    ".mp4": "video/mp4",
    ".mp3": "audio/mpeg",
};

/**
 * Content type for a stored file. Note the deliberate omissions: .svg and
 * .html are never served with their real type, because both execute script in
 * the browser under this origin and students can upload them.
 */
export function contentTypeFor(absolutePath: string): string {
    return MIME_TYPES[path.extname(absolutePath).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Homework is the one place .html/.htm/.svg are accepted (students submit
 * landing pages), and the content type that lets a teacher actually view them.
 * They are served as real documents only under uploads/homework/, and only
 * inside a CSP sandbox: without `allow-same-origin` the page gets a unique
 * opaque origin, so its scripts cannot read the portal's cookies/storage or
 * call the portal's APIs as the viewer, `connect-src 'none'` blocks exfiltration,
 * and `form-action`/`frame-ancestors` stop form posts and clickjacking.
 */
const HOMEWORK_DOCUMENT_TYPES: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
};

const HOMEWORK_DOCUMENT_CSP = [
    "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox",
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval' https:",
    "style-src 'unsafe-inline' https:",
    "img-src data: blob: https:",
    "font-src data: https:",
    "media-src data: blob: https:",
    "connect-src 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
].join("; ");

/** Content-Type (and CSP when it is an active document) for a stored file. */
export function servingHeadersFor(
    absolutePath: string,
    normalizedPath: string
): Record<string, string> {
    const ext = path.extname(absolutePath).toLowerCase();
    const documentType = HOMEWORK_DOCUMENT_TYPES[ext];
    if (
        documentType &&
        (ownerIdFor(normalizedPath) || /^(uploads\/)?resources\//.test(normalizedPath))
    ) {
        return { "Content-Type": documentType, "Content-Security-Policy": HOMEWORK_DOCUMENT_CSP };
    }
    return { "Content-Type": contentTypeFor(absolutePath) };
}
