export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { bulkImportBooks } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionStaff, unauthorized } from "@/lib/library/http";

/**
 * POST /api/admin/library/books/bulk { rows: [{ line, title, author, category, copies, description }] }
 * The page reads the Excel/CSV in the browser and sends the rows; all of them
 * are checked again here and saved together, or none are.
 */
export async function POST(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await bulkImportBooks(session.courseId, session, body.rows), { status: 201 });
    } catch (error) {
        return libraryErrorResponse(error, "bulk import");
    }
}
