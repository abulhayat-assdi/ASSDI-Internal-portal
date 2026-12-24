import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PAGE = 50;

/** GET /api/student/notifications — the signed-in student's own, newest first. */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const where = { courseId: user.courseId, userId: user.id };
    return withCourseContext({ courseId: user.courseId, isSuperAdmin: false }, async (tx) => {
        const items = await tx.studentNotification.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take: PAGE,
            select: { id: true, type: true, title: true, body: true, href: true, readAt: true, createdAt: true },
        });
        const unread = await tx.studentNotification.count({ where: { ...where, readAt: null } });
        return NextResponse.json({ items, unread });
    });
}

/** POST /api/student/notifications — mark read: { id } for one, { all: true } for every one. */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await req.json().catch(() => null);
    const id = typeof body?.id === "string" && body.id ? body.id : null;
    if (!id && body?.all !== true) {
        return NextResponse.json({ error: "id or all required" }, { status: 400 });
    }
    const where = { courseId: user.courseId, userId: user.id, readAt: null };
    await withCourseContext({ courseId: user.courseId, isSuperAdmin: false }, (tx) =>
        tx.studentNotification.updateMany({ where: id ? { ...where, id } : where, data: { readAt: new Date() } })
    );
    return NextResponse.json({ success: true });
}
