import { NextRequest, NextResponse } from "next/server";
import { errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { myOpenTasks } from "@/lib/noticeBoard/server/minutes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET — the caller's open meeting action items. */
export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const items = await inCourse(user.courseId, (tx) => myOpenTasks(tx, user.courseId, user.id));
        return NextResponse.json({ items });
    } catch (error) {
        return errorResponse(error, "my tasks");
    }
}
