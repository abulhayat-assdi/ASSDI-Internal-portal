import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { saveMinutes } from "@/lib/noticeBoard/server/minutes";
import { minutesSchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PUT — save (or re-send with sendEmail) meeting minutes + action items. Meeting categories only. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(minutesSchema, await readJson(req));
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => saveMinutes(tx, user.courseId, id, body, actor), 20_000);
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json({ event: result.event });
    } catch (error) {
        return errorResponse(error, "save minutes");
    }
}
