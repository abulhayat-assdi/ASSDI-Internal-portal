import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isSuperAdmin, isTeacherOrAdmin } from "@/lib/auth";
import { normalizeStoredPath, resolveStoredFile } from "@/lib/fileAccess";
import { anonymousAttachments, FEEDBACK_FILE_TYPES, fileExtension, parseAttachments } from "@/lib/feedbackFiles";
import { feedbackStoragePrefix } from "@/lib/feedbackStorage";
import { streamFileResponse } from "@/lib/fileStream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Everything else (Office files, ZIP, CSV) is downloaded, not opened. */
const INLINE = /^(image\/|video\/|audio\/|application\/pdf|text\/plain)/;

/**
 * GET /api/feedback/[id]/attachments/[fileId] — the only way to read a
 * feedback file: staff of the course, the student who sent it, or a super
 * admin. Staff get a neutral file name (see anonymousAttachments).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }) {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id, fileId } = await params;

    const platform = isSuperAdmin(user);
    const staff = !platform && isTeacherOrAdmin(user);
    if (staff && !hasRequiredPermission(user, "feedback")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (!platform && !user.courseId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const row = await withCourseContext(
        platform ? { courseId: null, isSuperAdmin: true } : { courseId: user.courseId!, isSuperAdmin: false },
        (tx) =>
            tx.feedback.findFirst({
                where: {
                    id,
                    ...(platform ? {} : { courseId: user.courseId! }),
                    ...(platform || staff ? {} : { studentUid: user.id }),
                },
                select: { courseId: true, attachments: true },
            })
    );
    const stored = parseAttachments(row?.attachments).find((a) => a.id === fileId);
    const normalized = stored ? normalizeStoredPath(stored.storedPath) : null;
    if (!row || !stored || !normalized?.startsWith(feedbackStoragePrefix(row.courseId))) {
        return NextResponse.json({ error: "File not found" }, { status: 404 });
    }
    const file = await resolveStoredFile(normalized);
    if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });

    const name = staff
        ? anonymousAttachments(row.attachments).find((a) => a.id === fileId)!.name
        : stored.name;
    const type = FEEDBACK_FILE_TYPES[fileExtension(normalized)] ?? "application/octet-stream";
    return streamFileResponse(req.headers.get("range"), file.absolutePath, file.size, {
        "Content-Type": type,
        "Content-Disposition": `${INLINE.test(type) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    });
}
