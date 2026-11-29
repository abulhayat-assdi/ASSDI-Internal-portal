export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import {
    cancelOwnExtension,
    cancelOwnLoan,
    getStudentLibrary,
    requestExtension,
    requestLoan,
} from "@/lib/library/server";
import { libraryErrorResponse, librarySessionStudent, unauthorized } from "@/lib/library/http";

/** GET /api/student/library — catalogue with availability, my current book and history. */
export async function GET() {
    const session = await librarySessionStudent();
    if (!session) return unauthorized();
    try {
        return NextResponse.json(await getStudentLibrary(session));
    } catch (error) {
        return libraryErrorResponse(error, "student GET");
    }
}

/**
 * POST /api/student/library
 *   { action: "request", bookId, startDate, dueDate, note? }
 *   { action: "cancel", loanId }
 *   { action: "extend", loanId, requestedDueDate, reason? }
 *   { action: "cancel_extension", extensionId }
 */
export async function POST(req: Request) {
    const session = await librarySessionStudent();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        switch (body.action) {
            case "request":
                return NextResponse.json(
                    await requestLoan(session, { bookId: body.bookId, startDate: body.startDate, dueDate: body.dueDate, note: body.note }),
                    { status: 201 }
                );
            case "cancel":
                return NextResponse.json(await cancelOwnLoan(session, body.loanId));
            case "extend":
                return NextResponse.json(
                    await requestExtension(session, { loanId: body.loanId, requestedDueDate: body.requestedDueDate, reason: body.reason }),
                    { status: 201 }
                );
            case "cancel_extension":
                return NextResponse.json(await cancelOwnExtension(session, body.extensionId));
            default:
                return NextResponse.json({ error: "Unknown action" }, { status: 400 });
        }
    } catch (error) {
        return libraryErrorResponse(error, "student POST");
    }
}
