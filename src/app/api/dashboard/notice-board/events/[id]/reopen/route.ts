import { NextRequest, NextResponse } from "next/server";
import { reopenEvent } from "@/lib/noticeBoard/server/events";
import { actorOf, errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const event = await inCourse(user.courseId, (tx) => reopenEvent(tx, user.courseId, id, actorOf(user)));
        return NextResponse.json({ event });
    } catch (error) {
        return errorResponse(error, "reopen event");
    }
}
