import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit, leavePortalAdmin } from "@/lib/leavePortal/admin";
import { retryAccount } from "@/lib/leavePortal/provision";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ accountId: z.string().min(1) });

/** POST /api/admin/leave-portal/retry { accountId } → { accountId, status, lpUserId, message } */
export async function POST(req: NextRequest) {
    const ctx = await leavePortalAdmin(req, { write: true });
    if (!ctx) return NextResponse.json({ error: "Forbidden (or the leave portal is not switched on for this course)" }, { status: 403 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "accountId is required" }, { status: 400 });
    try {
        const result = await retryAccount(ctx.courseId, parsed.data.accountId);
        await audit(ctx.courseId, ctx.user, "LEAVE_PORTAL_RETRY", parsed.data.accountId, `Leave-portal account retry: ${result.status}`);
        return NextResponse.json(result);
    } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : "Retry failed" }, { status: 502 });
    }
}
