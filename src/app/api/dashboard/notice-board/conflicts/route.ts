import { NextRequest, NextResponse } from "next/server";
import { leaveConflicts, overlapConflicts } from "@/lib/noticeBoard/server/conflicts";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { conflictSchema, parseBody } from "@/lib/noticeBoard/server/schemas";
import { resolveTimeRange } from "@/lib/noticeBoard/server/timeInput";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST — overlapping programs + staff on approved leave in that time (warnings, never blocking). */
export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const body = parseBody(conflictSchema, await readJson(req));
        const range = resolveTimeRange(body);
        const [overlap, leave] = await Promise.all([
            inCourse(user.courseId, (tx) => overlapConflicts(tx, user.courseId, range, body.excludeEventId)),
            leaveConflicts(user.courseId, range, body.userIds),
        ]);
        return NextResponse.json({ conflicts: [...overlap, ...leave] });
    } catch (error) {
        return errorResponse(error, "conflicts");
    }
}
