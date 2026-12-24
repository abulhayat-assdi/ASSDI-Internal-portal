import { NextRequest, NextResponse } from "next/server";
import { badRequest } from "@/lib/noticeBoard/server/errors";
import { errorResponse, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { saveAttachmentFile } from "@/lib/noticeBoard/server/storage";
import { readUploadForm } from "@/lib/uploads/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST multipart "file" (≤10 MB; pdf/jpg/png/webp/doc/docx/xls/xlsx) → { attachment } to send with the event. */
export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const form = await readUploadForm(req, user.id).catch(() => null);
        const file = form?.get("file");
        if (!(file instanceof File)) throw badRequest("No file was received.");
        const attachment = await saveAttachmentFile(user.courseId, file);
        return NextResponse.json({ attachment }, { status: 201 });
    } catch (error) {
        return errorResponse(error, "upload");
    }
}
