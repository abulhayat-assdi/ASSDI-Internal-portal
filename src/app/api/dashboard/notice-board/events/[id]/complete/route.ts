import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { completeMeeting } from "@/lib/noticeBoard/server/minutes";
import { minutesSchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Meeting categories only (409 otherwise). Saves minutes + action items and marks completed. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(minutesSchema, await readJson(req));
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => completeMeeting(tx, user.courseId, id, body, actor), 20_000);
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json({ event: result.event });
    } catch (error) {
        return errorResponse(error, "complete meeting");
    }
}
