export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runNoticeBoardReminders } from "@/lib/noticeBoard/reminders";
import { sweepOrphanUploads } from "@/lib/noticeBoard/server/storage";

/**
 * POST /api/cron/notice-board-reminders — "starts in 1 hour" emails for
 * notice board programs, across every course. Fired every 10 minutes by
 * instrumentation.ts; CRON_SECRET in the x-cron-secret header, like the other
 * cron routes.
 */
function authorised(req: NextRequest): boolean {
    const expected = process.env.CRON_SECRET;
    if (!expected || expected.length < 16) return false;
    const provided = req.headers.get("x-cron-secret");
    if (!provided) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
    if (!authorised(req)) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const results = await runNoticeBoardReminders();
    // Housekeeping piggy-backs on this frequent job (self-throttled to every 6 h).
    const orphanUploadsRemoved = await sweepOrphanUploads();
    return NextResponse.json({
        ran: results.length,
        due: results.reduce((sum, r) => sum + r.due, 0),
        sent: results.reduce((sum, r) => sum + r.sent, 0),
        failed: results.reduce((sum, r) => sum + r.failed, 0),
        orphanUploadsRemoved,
        results,
    });
}
