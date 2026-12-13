import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { duplicateEvent } from "@/lib/noticeBoard/server/events";
import { actorOf, errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => duplicateEvent(tx, user.courseId, id, actor));
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json({ event: result.event }, { status: 201 });
    } catch (error) {
        return errorResponse(error, "duplicate event");
    }
}
