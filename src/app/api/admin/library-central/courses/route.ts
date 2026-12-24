export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { addAllBooksToCourse } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionCentral, unauthorized } from "@/lib/library/http";

/** POST { courseId } — show every book on the shelf in this course too. */
export async function POST(req: Request) {
    if (!(await librarySessionCentral())) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await addAllBooksToCourse(body.courseId));
    } catch (error) {
        return libraryErrorResponse(error, "add books to course");
    }
}
