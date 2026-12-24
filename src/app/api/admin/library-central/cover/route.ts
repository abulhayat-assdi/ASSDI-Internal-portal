export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import { randomUUID } from "crypto";
import path from "path";
import { getStorageBase } from "@/lib/fileAccess";
import { verifyFileSignature } from "@/lib/uploadGuard";
import { librarySessionCentral, unauthorized } from "@/lib/library/http";
import { COVER_DIR } from "@/lib/library/server";

const IMAGE_TYPES: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
};
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * POST /api/admin/library-central/cover (multipart, field "file") — a book's cover photo.
 * Images only, stored under library-covers/central/ and served
 * through /api/uploads like every other file (signed-in users only).
 * The page shrinks phone photos before sending, so they are usually small.
 */
export async function POST(req: Request) {
    const session = await librarySessionCentral();
    if (!session) return unauthorized();

    try {
        const form = await req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) {
            return NextResponse.json({ error: "কোনো ছবি পাওয়া যায়নি।" }, { status: 400 });
        }
        const ext = IMAGE_TYPES[file.type];
        if (!ext) {
            return NextResponse.json({ error: "শুধু JPG, PNG বা WebP ছবি দেওয়া যাবে।" }, { status: 400 });
        }
        if (file.size > MAX_BYTES) {
            return NextResponse.json({ error: "ছবিটি ৮ MB-এর বেশি বড়।" }, { status: 400 });
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const fileName = `${Date.now()}-${randomUUID().slice(0, 8)}${ext}`;
        const signatureError = verifyFileSignature(buffer, fileName);
        if (signatureError) {
            return NextResponse.json({ error: signatureError }, { status: 400 });
        }

        const subDir = `${COVER_DIR}/central`;
        const base = getStorageBase();
        const dir = path.resolve(base, subDir);
        if (!dir.startsWith(base + path.sep)) {
            return NextResponse.json({ error: "Invalid path" }, { status: 400 });
        }
        await mkdir(dir, { recursive: true });
        await writeFile(path.join(dir, fileName), buffer);

        return NextResponse.json({ url: `/api/uploads/${subDir}/${fileName}` }, { status: 201 });
    } catch (error) {
        console.error("[library] cover upload:", error);
        return NextResponse.json({ error: "ছবি আপলোড করা যায়নি।" }, { status: 500 });
    }
}
