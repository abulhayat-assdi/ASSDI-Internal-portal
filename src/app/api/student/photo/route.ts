import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { randomUUID } from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, invalidateUserOverrideCache } from "@/lib/auth";
import { getStorageBase, normalizeStoredPath, STUDENT_PHOTOS_PREFIX } from "@/lib/fileAccess";
import { verifyFileSignature } from "@/lib/uploadGuard";
import { readUploadForm, UploadIncompleteError } from "@/lib/uploads/server";
import { HOUR, rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EXTENSIONS: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
/** The browser shrinks the picture first, so anything near this was not sent by our page. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Sets the caller's own photo in both places it is read from (roster row and
 * login), then drops the file it replaces. Whose photo it is comes only from
 * the session, never from the request.
 */
async function savePhoto(
    user: { id: string; courseId: string; studentBatchName?: string | null; studentRoll?: string | null },
    photo: string | null
) {
    const { id, courseId } = user;
    const previous = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const login = await tx.user.findFirst({
            where: { id, courseId },
            select: { profileImageUrl: true, studentBatchName: true, studentRoll: true },
        });
        if (!login) throw new Error("student login not found");
        await tx.user.update({ where: { id }, data: { profileImageUrl: photo } });
        if (login.studentBatchName && login.studentRoll) {
            await tx.batchStudent.updateMany({
                where: { courseId, batchName: login.studentBatchName, roll: login.studentRoll },
                data: { photo },
            });
        }
        return login.profileImageUrl;
    });
    invalidateUserOverrideCache(id);

    // Only a file from this student's own photo folder; a Drive link or anything else is left alone.
    const old = previous?.startsWith("/api/uploads/") ? normalizeStoredPath(previous) : null;
    if (old && old.startsWith(`${STUDENT_PHOTOS_PREFIX}${courseId}/${id}/`)) {
        await rm(path.join(getStorageBase(), old), { force: true }).catch(() => undefined);
    }
}

/** POST /api/student/photo — a student uploads or replaces their own profile photo (form field "file"). */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!rateLimit(`student-photo:${user.id}`, 20, HOUR).ok) {
        return NextResponse.json({ error: "অনেকবার ছবি বদলানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 429 });
    }

    try {
        const file = (await readUploadForm(req, user.id)).get("file");
        if (!(file instanceof File) || !file.size) {
            return NextResponse.json({ error: "একটি ছবি বেছে নিন।" }, { status: 400 });
        }
        const extension = EXTENSIONS[file.type];
        if (!extension) {
            return NextResponse.json({ error: "শুধু JPG, PNG বা WebP ছবি দেওয়া যাবে।" }, { status: 400 });
        }
        if (file.size > MAX_PHOTO_BYTES) {
            return NextResponse.json({ error: "ছবিটি অনেক বড় (সর্বোচ্চ ৫ MB)।" }, { status: 400 });
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        const name = `${randomUUID()}${extension}`;
        if (verifyFileSignature(bytes, name)) {
            return NextResponse.json({ error: "ফাইলটি সঠিক ছবি নয়।" }, { status: 400 });
        }

        const relDir = `${STUDENT_PHOTOS_PREFIX}${user.courseId}/${user.id}`;
        const dir = path.join(getStorageBase(), relDir);
        await mkdir(dir, { recursive: true });
        const target = path.join(dir, name);
        await writeFile(target, bytes);
        const url = `/api/uploads/${relDir}/${name}`;
        try {
            await savePhoto({ ...user, courseId: user.courseId }, url);
        } catch (error) {
            await rm(target, { force: true });
            throw error;
        }
        return NextResponse.json({ url });
    } catch (error) {
        if (error instanceof UploadIncompleteError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error("[Student photo POST]", error);
        return NextResponse.json({ error: "ছবি সেভ করা যায়নি। আবার চেষ্টা করুন।" }, { status: 500 });
    }
}

/** DELETE /api/student/photo — remove their own photo. */
export async function DELETE(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
        await savePhoto({ ...user, courseId: user.courseId }, null);
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("[Student photo DELETE]", error);
        return NextResponse.json({ error: "ছবি মোছা যায়নি। আবার চেষ্টা করুন।" }, { status: 500 });
    }
}
