import { readFile } from "fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { normalizeStoredPath, resolveStoredFile } from "@/lib/fileAccess";
import { notFound } from "@/lib/noticeBoard/server/errors";
import { errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { ALLOWED_ATTACHMENT_TYPES, storagePrefix } from "@/lib/noticeBoard/server/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const INLINE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/** GET — stream an attachment (staff of the course only). ?download=1 forces a download. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "view");
        const { id } = await params;
        const row = await inCourse(user.courseId, (tx) =>
            tx.noticeEventAttachment.findFirst({ where: { id, courseId: user.courseId }, select: { fileName: true, storedPath: true } }),
        );
        if (!row) throw notFound("ফাইলটি পাওয়া যায়নি।");
        const normalized = normalizeStoredPath(row.storedPath);
        if (!normalized || !normalized.startsWith(storagePrefix(user.courseId))) throw notFound("ফাইলটি পাওয়া যায়নি।");
        const resolved = await resolveStoredFile(normalized);
        if (!resolved) throw notFound("ফাইলটি সার্ভারে পাওয়া যায়নি।");

        const ext = (normalized.match(/\.[^./]+$/)?.[0] ?? "").toLowerCase();
        const type = ALLOWED_ATTACHMENT_TYPES[ext] ?? "application/octet-stream";
        const inline = INLINE.has(type) && req.nextUrl.searchParams.get("download") !== "1";
        const asciiName = row.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
        const buffer = await readFile(resolved.absolutePath);
        return new NextResponse(new Uint8Array(buffer), {
            headers: {
                "Content-Type": type,
                "Content-Length": String(buffer.length),
                "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store",
            },
        });
    } catch (error) {
        return errorResponse(error, "attachment");
    }
}
