export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { getStaffOverview, updateSettings } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionStaff, unauthorized } from "@/lib/library/http";

/** GET /api/admin/library — books with counts, everything out or waiting, settings. */
export async function GET() {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        return NextResponse.json(await getStaffOverview(session.courseId));
    } catch (error) {
        return libraryErrorResponse(error, "overview");
    }
}

/** PUT /api/admin/library { maxLoanDays } — library settings. */
export async function PUT(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await updateSettings(session.courseId, { maxLoanDays: body.maxLoanDays }));
    } catch (error) {
        return libraryErrorResponse(error, "settings");
    }
}
