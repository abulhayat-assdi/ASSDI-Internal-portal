export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { courseOfLoan, getLoanHistory, staffDecideExtension, staffLoanAction, staffSetDueDate } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionCentral, unauthorized } from "@/lib/library/http";

/** GET ?status=&q=&courseId= — the record of every course, or of one. */
export async function GET(req: Request) {
    if (!(await librarySessionCentral())) return unauthorized();
    try {
        const params = new URL(req.url).searchParams;
        return NextResponse.json(
            await getLoanHistory(null, { status: params.get("status"), q: params.get("q"), courseId: params.get("courseId") })
        );
    } catch (error) {
        return libraryErrorResponse(error, "central history");
    }
}

/** PATCH — same bodies as /api/admin/library/loans, run in the loan's own course. */
export async function PATCH(req: Request) {
    const session = await librarySessionCentral();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        if (body.action === "extension") {
            const courseId = await courseOfLoan({ extensionId: body.extensionId });
            return NextResponse.json(
                await staffDecideExtension(courseId, session, { extensionId: body.extensionId, approve: body.approve, note: body.note })
            );
        }
        const courseId = await courseOfLoan({ loanId: body.loanId });
        if (body.action === "set_due") {
            return NextResponse.json(await staffSetDueDate(courseId, session, { loanId: body.loanId, dueDate: body.dueDate }));
        }
        return NextResponse.json(
            await staffLoanAction(courseId, session, { loanId: body.loanId, action: body.action, note: body.note, dueDate: body.dueDate })
        );
    } catch (error) {
        return libraryErrorResponse(error, "central loan action");
    }
}
