export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { getLoanHistory, staffDecideExtension, staffLoanAction, staffSetDueDate } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionStaff, unauthorized } from "@/lib/library/http";

/** GET ?status=&q= — full record, plus per-student borrow totals. */
export async function GET(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const params = new URL(req.url).searchParams;
        return NextResponse.json(await getLoanHistory(session.courseId, { status: params.get("status"), q: params.get("q") }));
    } catch (error) {
        return libraryErrorResponse(error, "history");
    }
}

/**
 * PATCH
 *   { loanId, action: approve|reject|issue|return|cancel|lost|damaged, note?, dueDate? }
 *   { loanId, action: "set_due", dueDate }
 *   { extensionId, action: "extension", approve: boolean, note? }
 */
export async function PATCH(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        if (body.action === "extension") {
            return NextResponse.json(
                await staffDecideExtension(session.courseId, session, { extensionId: body.extensionId, approve: body.approve, note: body.note })
            );
        }
        if (body.action === "set_due") {
            return NextResponse.json(await staffSetDueDate(session.courseId, session, { loanId: body.loanId, dueDate: body.dueDate }));
        }
        return NextResponse.json(
            await staffLoanAction(session.courseId, session, { loanId: body.loanId, action: body.action, note: body.note, dueDate: body.dueDate })
        );
    } catch (error) {
        return libraryErrorResponse(error, "loan action");
    }
}
