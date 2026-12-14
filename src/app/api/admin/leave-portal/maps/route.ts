import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit, leavePortalAdmin, saveBatchMaps, saveCourseMap } from "@/lib/leavePortal/admin";
import { isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const courseSchema = z.object({ lpCourseId: z.number().int().positive() });
const batchSchema = z.object({
    maps: z
        .array(z.object({ batchId: z.string().min(1), lpBatchId: z.number().int().positive().nullable(), enabled: z.boolean().optional() }))
        .min(1)
        .max(200),
});

/**
 * PUT /api/admin/leave-portal/maps
 *   { lpCourseId }                                   → save the course map → { lpCourseId, lpCourseName, disabledBatchMaps }
 *   { maps: [{ batchId, lpBatchId|null, enabled? }] } → save/remove batch maps → { ok: true }
 */
export async function PUT(req: NextRequest) {
    const ctx = await leavePortalAdmin(req, { write: true });
    if (!ctx) return NextResponse.json({ error: "Forbidden (or the leave portal is not switched on for this course)" }, { status: 403 });
    const body = await req.json().catch(() => null);
    try {
        const c = courseSchema.safeParse(body);
        if (c.success) {
            // Which leave-portal course we are decides who becomes Incharge: course admins only.
            if (!isAdmin(ctx.user)) return NextResponse.json({ error: "Only a course admin can change the course map." }, { status: 403 });
            const saved = await saveCourseMap(ctx.courseId, c.data.lpCourseId);
            await audit(ctx.courseId, ctx.user, "LEAVE_PORTAL_COURSE_MAP", String(saved.lpCourseId), `Mapped course to leave-portal course "${saved.lpCourseName}"`);
            return NextResponse.json(saved);
        }
        const b = batchSchema.safeParse(body);
        if (!b.success) return NextResponse.json({ error: "Send { lpCourseId } or { maps: [...] }" }, { status: 400 });
        await saveBatchMaps(ctx.courseId, b.data.maps);
        await audit(ctx.courseId, ctx.user, "LEAVE_PORTAL_BATCH_MAP", b.data.maps.map((m) => m.batchId).join(","), `Saved ${b.data.maps.length} leave-portal batch map(s)`);
        return NextResponse.json({ ok: true });
    } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : "Could not save" }, { status: 400 });
    }
}
