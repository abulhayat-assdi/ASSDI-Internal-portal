export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createBook, deleteBook, updateBook } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionStaff, unauthorized } from "@/lib/library/http";

/** POST — add a book { title, author?, category?, description?, coverUrl?, totalCopies } */
export async function POST(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await createBook(session.courseId, session, body), { status: 201 });
    } catch (error) {
        return libraryErrorResponse(error, "create book");
    }
}

/** PATCH — edit / archive { id, ...fields } */
export async function PATCH(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const { id, ...fields } = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await updateBook(session.courseId, id, fields));
    } catch (error) {
        return libraryErrorResponse(error, "update book");
    }
}

/** DELETE ?id= — only a book that was never requested. */
export async function DELETE(req: Request) {
    const session = await librarySessionStaff();
    if (!session) return unauthorized();
    try {
        const id = new URL(req.url).searchParams.get("id");
        await deleteBook(session.courseId, id);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return libraryErrorResponse(error, "delete book");
    }
}
