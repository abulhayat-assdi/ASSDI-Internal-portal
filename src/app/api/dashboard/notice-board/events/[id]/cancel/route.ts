import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { cancelEvent } from "@/lib/noticeBoard/server/events";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { cancelSchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Meeting categories only (409 otherwise). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const { reason } = parseBody(cancelSchema, await readJson(req));
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => cancelEvent(tx, user.courseId, id, reason, actor));
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json({ event: result.event });
    } catch (error) {
        return errorResponse(error, "cancel meeting");
    }
}
