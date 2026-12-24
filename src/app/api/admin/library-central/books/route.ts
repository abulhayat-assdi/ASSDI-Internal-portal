export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createBook, deleteBook, updateBook } from "@/lib/library/server";
import { libraryErrorResponse, librarySessionCentral, unauthorized } from "@/lib/library/http";

/** POST — add a book { title, author?, category?, description?, coverUrl?, totalCopies, courseIds } */
export async function POST(req: Request) {
    const session = await librarySessionCentral();
    if (!session) return unauthorized();
    try {
        const body = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await createBook(session, body), { status: 201 });
    } catch (error) {
        return libraryErrorResponse(error, "create book");
    }
}

/** PATCH — edit / archive { id, ...fields } */
export async function PATCH(req: Request) {
    const session = await librarySessionCentral();
    if (!session) return unauthorized();
    try {
        const { id, ...fields } = (await req.json().catch(() => ({}))) ?? {};
        return NextResponse.json(await updateBook(id, fields));
    } catch (error) {
        return libraryErrorResponse(error, "update book");
    }
}

/** DELETE ?id= — only a book that was never requested. */
export async function DELETE(req: Request) {
    const session = await librarySessionCentral();
    if (!session) return unauthorized();
    try {
        const id = new URL(req.url).searchParams.get("id");
        await deleteBook(id);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return libraryErrorResponse(error, "delete book");
    }
}
