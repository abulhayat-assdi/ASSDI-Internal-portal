import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { createEvent } from "@/lib/noticeBoard/server/events";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { listEvents } from "@/lib/noticeBoard/server/queries";
import { createEventSchema, parseBody } from "@/lib/noticeBoard/server/schemas";
import { verifyUploadedFiles } from "@/lib/noticeBoard/server/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/dashboard/notice-board/events?from&to&categoryId&batchId&q&scope&mine=1 */
export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const sp = req.nextUrl.searchParams;
        const events = await inCourse(user.courseId, (tx) =>
            listEvents(tx, user.courseId, user.id, {
                from: sp.get("from"),
                to: sp.get("to"),
                categoryId: sp.get("categoryId"),
                batchId: sp.get("batchId"),
                q: sp.get("q"),
                scope: sp.get("scope"),
                mine: sp.get("mine") === "1" || sp.get("mine") === "true",
            }),
        );
        return NextResponse.json({ events });
    } catch (error) {
        return errorResponse(error, "list events");
    }
}

/** POST /api/dashboard/notice-board/events — create (or a recurring series). */
export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const body = parseBody(createEventSchema, await readJson(req));
        const files = await verifyUploadedFiles(user.courseId, body.attachments);
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => createEvent(tx, user.courseId, body, files, actor), 30_000);
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json(
            body.recurrence ? { event: result.event, created: result.created } : { event: result.event },
            { status: 201 },
        );
    } catch (error) {
        return errorResponse(error, "create event");
    }
}
