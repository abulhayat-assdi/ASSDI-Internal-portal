import { NextRequest, NextResponse } from "next/server";
import { canManageNoticeBoard } from "@/lib/noticeBoard/access";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { deleteEvent, upcomingMailedTargets, updateEvent } from "@/lib/noticeBoard/server/events";
import { loadEvent, type LoadedEvent } from "@/lib/noticeBoard/mailing";
import { notifyEventsDeleted } from "@/lib/noticeBoard/notify";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { getEventDetail } from "@/lib/noticeBoard/server/queries";
import { parseBody, updateEventSchema } from "@/lib/noticeBoard/server/schemas";
import { unlinkStoredFiles, verifyUploadedFiles } from "@/lib/noticeBoard/server/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
    try {
        const user = await requireBoardSession(req, "view");
        const { id } = await params;
        const event = await inCourse(user.courseId, (tx) => getEventDetail(tx, user.courseId, id, canManageNoticeBoard(user)));
        return NextResponse.json({ event });
    } catch (error) {
        return errorResponse(error, "get event");
    }
}

/** PATCH — "Adjust". applyToSeries: "this" (default) | "following". */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(updateEventSchema, await readJson(req));
        const files = await verifyUploadedFiles(user.courseId, body.attachments);
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => updateEvent(tx, user.courseId, id, body, files, actor), 30_000);
        fireNotices(user.courseId, actor.name, result.notices);
        if (result.orphanFiles?.length) void unlinkStoredFiles(result.orphanFiles);
        return NextResponse.json({ event: result.event });
    } catch (error) {
        return errorResponse(error, "update event");
    }
}

/** DELETE ?series=this|following */
export async function DELETE(req: NextRequest, { params }: Ctx) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const series = req.nextUrl.searchParams.get("series") === "following" ? "following" : "this";
        // Snapshot what recipients must hear about before the rows are gone.
        const mailIds = await inCourse(user.courseId, (tx) => upcomingMailedTargets(tx, user.courseId, id, series));
        const snapshots: LoadedEvent[] = [];
        for (const eventId of mailIds) {
            const s = await loadEvent(user.courseId, eventId);
            if (s) snapshots.push(s);
        }
        const orphanFiles = await inCourse(user.courseId, (tx) => deleteEvent(tx, user.courseId, id, series), 30_000);
        void unlinkStoredFiles(orphanFiles);
        if (snapshots.length) void notifyEventsDeleted({ courseId: user.courseId, actorName: actorOf(user).name, snapshots });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorResponse(error, "delete event");
    }
}
