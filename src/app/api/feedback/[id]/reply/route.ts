import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isTeacherOrAdmin } from "@/lib/auth";
import { MAX_FEEDBACK_REPLY_LENGTH } from "@/lib/feedbackFiles";
import { pushStudentNotification, removeStudentNotifications } from "@/lib/studentNotifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const REPLY_SELECT = { isRead: true, replyText: true, repliedAt: true, repliedByName: true } as const;

/** PUT /api/feedback/[id]/reply — send or edit the reply. Also marks the feedback read. */
export async function PUT(req: NextRequest, { params }: Ctx) {
    const user = await getSessionUser(req);
    if (!user || !isTeacherOrAdmin(user) || !hasRequiredPermission(user, "feedback") || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;
    const { id } = await params;

    try {
        const body = await req.json().catch(() => null);
        const text = typeof body?.reply === "string" ? body.reply.trim() : "";
        if (!text) return NextResponse.json({ error: "Write a reply first." }, { status: 400 });
        if (text.length > MAX_FEEDBACK_REPLY_LENGTH) {
            return NextResponse.json({ error: `The reply can be at most ${MAX_FEEDBACK_REPLY_LENGTH} characters.` }, { status: 400 });
        }

        // Read here for the notification only; it never goes back to staff (feedback is anonymous).
        let studentUid: string | null = null;
        const item = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const existing = await tx.feedback.findFirst({ where: { id, courseId }, select: { isRead: true, studentUid: true } });
            if (!existing) return null;
            studentUid = existing.studentUid;
            const now = new Date();
            return tx.feedback.update({
                where: { id, courseId },
                data: {
                    replyText: text,
                    repliedAt: now,
                    repliedByUid: user.id,
                    repliedByName: user.displayName || "",
                    replySeenAt: null,
                    ...(existing.isRead ? {} : { isRead: true, readByUid: user.id, readAt: now }),
                },
                select: REPLY_SELECT,
            });
        });
        if (!item) return NextResponse.json({ error: "Feedback not found." }, { status: 404 });
        if (studentUid) {
            pushStudentNotification(courseId, { userId: studentUid }, {
                type: "feedback",
                title: "আপনার ফিডব্যাকের উত্তর এসেছে",
                lines: [text],
                href: "/student-dashboard/feedback",
                refKey: `feedback:${id}`,
            });
        }
        return NextResponse.json(item);
    } catch (error) {
        console.error("[Feedback Reply PUT]", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}

/** DELETE /api/feedback/[id]/reply — take the reply back. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
    const user = await getSessionUser(req);
    if (!user || !isTeacherOrAdmin(user) || !hasRequiredPermission(user, "feedback") || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;
    const { id } = await params;

    const { count } = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        await removeStudentNotifications(tx, courseId, `feedback:${id}`);
        return tx.feedback.updateMany({
            where: { id, courseId },
            data: { replyText: null, repliedAt: null, repliedByUid: null, repliedByName: null, replySeenAt: null },
        });
    });
    if (!count) return NextResponse.json({ error: "Feedback not found." }, { status: 404 });
    return NextResponse.json({ success: true });
}
