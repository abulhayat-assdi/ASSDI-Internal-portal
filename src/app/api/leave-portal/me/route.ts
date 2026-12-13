import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { leavePortalActive } from "@/lib/leavePortal/accounts";
import { leavePortalOrigin, leavePortalUrl } from "@/lib/leavePortal/config";
import { leavePortalRoleFor } from "@/lib/leavePortal/compute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/leave-portal/me → { active, role, portalUrl, portalOrigin }
 * Lets the leave pages decide between the Leave Portal launcher and the old
 * leave UI. `active` = configured AND the course feature `leave_portal` is on.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user?.courseId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const active = await leavePortalActive(user.courseId).catch(() => false);
    return NextResponse.json(
        { active, role: leavePortalRoleFor(user), portalUrl: leavePortalUrl(), portalOrigin: leavePortalOrigin() },
        { headers: { "Cache-Control": "no-store" } },
    );
}
