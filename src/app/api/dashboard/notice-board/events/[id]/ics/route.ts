import { NextRequest, NextResponse } from "next/server";
import { buildIcs, htmlToPlainText } from "@/lib/noticeBoard/ics";
import { icsUid } from "@/lib/noticeBoard/server/dispatch";
import { notFound } from "@/lib/noticeBoard/server/errors";
import { errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET — the program as an .ics file (CANCEL when cancelled). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "view");
        const { id } = await params;
        const event = await inCourse(user.courseId, (tx) =>
            tx.noticeEvent.findFirst({
                where: { id, courseId: user.courseId },
                select: { id: true, title: true, description: true, location: true, onlineLink: true, startAt: true, endAt: true, allDay: true, sequence: true, status: true, createdByName: true },
            }),
        );
        if (!event) throw notFound();

        const location = [event.location.trim(), event.onlineLink.trim()].filter(Boolean).join(" — ");
        const ics = buildIcs({
            uid: icsUid(event.id),
            sequence: event.sequence,
            method: event.status === "cancelled" ? "CANCEL" : "PUBLISH",
            title: event.title,
            description: htmlToPlainText(event.description),
            location,
            url: `${req.nextUrl.origin}/dashboard/notice-board?event=${encodeURIComponent(event.id)}`,
            startAt: event.startAt,
            endAt: event.endAt,
            allDay: event.allDay,
            organizerName: event.createdByName || null,
        });
        return new NextResponse(ics, {
            headers: {
                "Content-Type": "text/calendar; charset=utf-8",
                "Content-Disposition": `attachment; filename="program-${event.id.slice(0, 8)}.ics"`,
                "Cache-Control": "no-store",
            },
        });
    } catch (error) {
        return errorResponse(error, "ics");
    }
}
