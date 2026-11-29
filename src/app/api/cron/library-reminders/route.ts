export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runLibraryReminders } from "@/lib/library/reminders";

/**
 * POST /api/cron/library-reminders — book due-tomorrow reminders and overdue
 * alerts. Fired daily at 07:00 Asia/Dhaka by instrumentation.ts; CRON_SECRET
 * in the x-cron-secret header, like the other cron routes.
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
    const results = await runLibraryReminders();
    return NextResponse.json({
        ran: results.length,
        sent: results.reduce((sum, r) => sum + r.sent, 0),
        results,
    });
}
