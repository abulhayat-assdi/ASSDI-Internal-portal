export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { getStaffOverview, updateSettings } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionCentral, unauthorized } from "@/lib/library/http";

/** GET /api/admin/library-central — every book, and every course's loans and settings. */
export async function GET() {
    if (!(await librarySessionCentral())) return unauthorized();
    try {
        return NextResponse.json(await getStaffOverview(null));
    } catch (error) {
        return libraryErrorResponse(error, "central overview");
    }
}

/** PUT { courseId, maxLoanDays } — one course's library settings. */
export async function PUT(req: Request) {
    if (!(await librarySessionCentral())) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        if (typeof body.courseId !== "string" || !body.courseId) {
            return NextResponse.json({ error: "কোর্সটি পাওয়া যায়নি।" }, { status: 400 });
        }
        return NextResponse.json(await updateSettings(body.courseId, { maxLoanDays: body.maxLoanDays }));
    } catch (error) {
        return libraryErrorResponse(error, "central settings");
    }
}
