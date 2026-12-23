import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isSuperAdmin } from "@/lib/auth";
import { ownAttachments } from "@/lib/feedbackFiles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CATEGORIES = ["CourseContent", "Teacher", "Facilities", "Administration", "Other"] as const;

/**
 * GET /api/saas/feedback — super_admin only: every course's feedback, with
 * the submitting student's identity included. Every other role only ever
 * sees the anonymized shape from /api/feedback.
 */
export async function GET(req: NextRequest) {
    const caller = await getSessionUser(req);
    if (!caller || !isSuperAdmin(caller)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const courseId = searchParams.get("courseId");
    const category = searchParams.get("category");
    const readParam = searchParams.get("isRead");
    // "general" = feedback with no form; an id = that form's folder.
    const formParam = searchParams.get("formId");

    const items = await withCourseContext({ courseId: null, isSuperAdmin: true }, (tx) =>
        tx.feedback.findMany({
            where: {
                ...(courseId ? { courseId } : {}),
                ...(formParam === "general" ? { formId: null } : formParam ? { formId: formParam } : {}),
                ...(category && CATEGORIES.includes(category as any) ? { category: category as any } : {}),
                ...(readParam === "true" ? { isRead: true } : readParam === "false" ? { isRead: false } : {}),
            },
            include: { course: { select: { id: true, slug: true, name: true } } },
            orderBy: { createdAt: "desc" },
            take: 500,
        })
    );

    return NextResponse.json(items.map((i) => ({ ...i, attachments: ownAttachments(i.attachments) })));
}
