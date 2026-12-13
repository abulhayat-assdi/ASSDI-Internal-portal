import { NextRequest, NextResponse } from "next/server";
import { leavePortalAdmin, leavePortalStatus } from "@/lib/leavePortal/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/admin/leave-portal → {
 *   configured, featureEnabled, portalUrl,
 *   courseMap: { lpCourseId, lpCourseName } | null,
 *   batches: [{ batchId, name, status, students, map: { lpCourseId, lpBatchId, lpBatchNumber, enabled } | null,
 *               accounts: { LINKED, CREATED, ERROR, WARNING } }],
 *   counts: { LINKED, CREATED, ERROR, WARNING },
 *   problems: [{ accountId, kind, name, detail, mobile, status, lastError, updatedAt }]
 * }   (admin or admin_leave)
 */
export async function GET(req: NextRequest) {
    const ctx = await leavePortalAdmin(req);
    if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json(await leavePortalStatus(ctx.courseId));
}
