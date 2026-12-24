import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequestOrBearer } from "@/lib/auth";
import { discardUpload, saveChunk } from "@/lib/uploads/server";
import { MAX_CHUNK_BYTES, MAX_UPLOAD_BYTES, isUploadId } from "@/lib/uploads/shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PUT /api/storage/chunk?id=&offset=&length= — one piece of a file (raw bytes).
 * → { received }: bytes held so far. 409 means "continue from `received`".
 */
export async function PUT(request: NextRequest) {
    const user = await getSessionUserFromRequestOrBearer(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const params = request.nextUrl.searchParams;
    const id = params.get("id");
    const offset = Number(params.get("offset") ?? NaN);
    const length = Number(params.get("length") ?? NaN);
    if (
        !isUploadId(id) ||
        !Number.isInteger(offset) || offset < 0 ||
        !Number.isInteger(length) || length < 1 || length > MAX_CHUNK_BYTES
    ) {
        return NextResponse.json({ error: "Invalid upload request" }, { status: 400 });
    }
    if (offset + length > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: "File too large (Max 100MB)" }, { status: 413 });
    }

    // A dropped connection leaves a short body. 408 tells the browser to resend.
    const data = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (data.length !== length) {
        return NextResponse.json({ error: "Incomplete piece" }, { status: 408 });
    }

    try {
        const { stored, received } = await saveChunk(user.id, id, offset, data);
        return NextResponse.json({ received }, { status: stored ? 200 : 409 });
    } catch (error) {
        console.error("[Upload chunk]", error);
        return NextResponse.json({ error: "Could not store the file. Please try again." }, { status: 500 });
    }
}

/** DELETE /api/storage/chunk?id= — the file has been used; drop the pieces. */
export async function DELETE(request: NextRequest) {
    const user = await getSessionUserFromRequestOrBearer(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const id = request.nextUrl.searchParams.get("id");
    if (!isUploadId(id)) return NextResponse.json({ error: "Invalid upload id" }, { status: 400 });
    await discardUpload(user.id, id);
    return NextResponse.json({ success: true });
}
