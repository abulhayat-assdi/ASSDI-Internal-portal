import { NextRequest, NextResponse } from "next/server";
import { setPinned } from "@/lib/noticeBoard/server/events";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { parseBody, pinSchema } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const { pinned } = parseBody(pinSchema, await readJson(req));
        const event = await inCourse(user.courseId, (tx) => setPinned(tx, user.courseId, id, pinned, actorOf(user)));
        return NextResponse.json({ event });
    } catch (error) {
        return errorResponse(error, "pin event");
    }
}
