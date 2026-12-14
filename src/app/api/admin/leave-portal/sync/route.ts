import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit, leavePortalAdmin } from "@/lib/leavePortal/admin";
import { syncBatch } from "@/lib/leavePortal/provision";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const schema = z.object({ batchId: z.string().min(1), apply: z.boolean() });

/**
 * POST /api/admin/leave-portal/sync { batchId, apply }
 * apply=false → preview (read-only), apply=true → link/create accounts.
 * → { batchId, applied, lpBatch: { id, name, isActive } | null,
 *     counts: { ok, link, link_warning, move, create, error },
 *     rows: [{ batchStudentId, roll, name, mobile, action, detail, status? }] }
 */
export async function POST(req: NextRequest) {
    const ctx = await leavePortalAdmin(req, { write: true });
    if (!ctx) return NextResponse.json({ error: "Forbidden (or the leave portal is not switched on for this course)" }, { status: 403 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "batchId and apply are required" }, { status: 400 });
    const { batchId, apply } = parsed.data;
    if (apply) {
        const rl = rateLimit(`leave-portal-sync:${ctx.courseId}`, 20, 60 * 60 * 1000);
        if (!rl.ok) return NextResponse.json({ error: "Too many syncs — try again later." }, { status: 429 });
    }
    try {
        const result = await syncBatch(ctx.courseId, batchId, apply);
        if (apply) {
            const c = result.counts;
            await audit(ctx.courseId, ctx.user, "LEAVE_PORTAL_SYNC", batchId, `Leave-portal sync: ${c.create} created, ${c.link + c.link_warning} linked, ${c.error} errors`);
        }
        return NextResponse.json(result);
    } catch (err) {
        console.error("[leave-portal] sync failed:", err instanceof Error ? err.message : "unknown");
        return NextResponse.json({ error: err instanceof Error ? err.message : "Sync failed" }, { status: 502 });
    }
}
