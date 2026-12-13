import { NextRequest, NextResponse } from "next/server";
import { leavePortalAdmin, listLpBatches, listLpCourses } from "@/lib/leavePortal/admin";
import { LeavePortalError } from "@/lib/leavePortal/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/admin/leave-portal/lp                → { courses: [{ id, name }] }
 * GET /api/admin/leave-portal/lp?lpCourseId=N   → { courses, batches: [{ id, course_id, number, name, is_active }] }
 * Reads the leave portal's own course / batch lists.
 */
export async function GET(req: NextRequest) {
    const ctx = await leavePortalAdmin(req);
    if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const raw = req.nextUrl.searchParams.get("lpCourseId");
    const lpCourseId = raw ? Number(raw) : null;
    if (raw && !Number.isInteger(lpCourseId)) return NextResponse.json({ error: "lpCourseId must be a number" }, { status: 400 });
    try {
        const courses = await listLpCourses();
        const batches = lpCourseId ? await listLpBatches(lpCourseId) : undefined;
        return NextResponse.json({ courses, ...(batches ? { batches } : {}) });
    } catch (err) {
        const status = err instanceof LeavePortalError && err.kind === "not_configured" ? 503 : 502;
        return NextResponse.json({ error: err instanceof Error ? err.message : "Leave portal error" }, { status });
    }
}
