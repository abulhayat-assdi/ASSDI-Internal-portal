import { NextRequest, NextResponse } from "next/server";
import { fireNotices } from "@/lib/noticeBoard/server/dispatch";
import { actorOf, errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { applyTemplateSchema, parseBody } from "@/lib/noticeBoard/server/schemas";
import { applyTemplate } from "@/lib/noticeBoard/server/templates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST — one program per (non-skipped) step per batch, "{batch}" replaced by the batch name. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(applyTemplateSchema, await readJson(req));
        const actor = actorOf(user);
        const result = await inCourse(user.courseId, (tx) => applyTemplate(tx, user.courseId, id, body, actor), 30_000);
        fireNotices(user.courseId, actor.name, result.notices);
        return NextResponse.json({ events: result.events }, { status: 201 });
    } catch (error) {
        return errorResponse(error, "apply template");
    }
}
