import { NextRequest, NextResponse } from "next/server";
import { canManageNoticeBoard } from "@/lib/noticeBoard/access";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { setActionItemDone } from "@/lib/noticeBoard/server/minutes";
import { doneSchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH { done } — managers, or the item's own assignee. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "view");
        const { id } = await params;
        const { done } = parseBody(doneSchema, await readJson(req));
        const item = await inCourse(user.courseId, (tx) =>
            setActionItemDone(tx, user.courseId, id, done, actorOf(user), canManageNoticeBoard(user)),
        );
        return NextResponse.json({ item });
    } catch (error) {
        return errorResponse(error, "action item");
    }
}
