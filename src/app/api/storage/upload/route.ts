import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs";
import { getSessionUserFromRequestOrBearer } from "@/lib/auth";
import { checkUserQuota, verifyFileSignature, verifyHomeworkFile } from "@/lib/uploadGuard";
import { UploadIncompleteError, oncePerRequest, readUploadForm } from "@/lib/uploads/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Returns the base directory for stored files.
 * Uses LOCAL_STORAGE_PATH (Docker volume) → UPLOAD_DIR → <cwd>/public fallback.
 */
function getStorageBase(): string {
    const configured = process.env.LOCAL_STORAGE_PATH || process.env.UPLOAD_DIR;
    if (configured) {
        return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
    }
    return path.resolve(process.cwd(), "public");
}

/**
 * POST /api/storage/upload
 * FormData: { file, category (homework|resource|quiz), path (optional) }
 */
export async function POST(request: NextRequest) {
    const sessionUser = await getSessionUserFromRequestOrBearer(request);
    if (!sessionUser) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const formData = await readUploadForm(request, sessionUser.id);
        const file = formData.get("file") as File;
        const category = (formData.get("category") as string) || "resource";
        const subPath = formData.get("path") as string;

        if (!file) {
            return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
        }

        const ALLOWED_EXTENSIONS = new Set([
            ".pdf", ".jpg", ".jpeg", ".png", ".gif", ".webp",
            ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
            ".csv", ".txt", ".zip", ".mp4", ".mp3",
            // .html/.htm and .svg execute script, so they are excluded for
            // general uploads. Homework is the exception (students submit
            // landing pages): it is content-scanned below and served back from
            // a sandboxed, script-isolated response (see /api/file).
        ]);
        const HOMEWORK_ONLY_EXTENSIONS = new Set([".html", ".htm", ".svg", ".md", ".markdown"]);

        const ext = path.extname(file.name).toLowerCase();
        // Staff (teacher/admin) may also add .html/.htm to the resource library.
        // They are content-scanned and served sandboxed like homework.
        const role = String((sessionUser as { role?: string }).role || "").toLowerCase();
        const isStaff = role === "teacher" || role === "admin" || role === "super_admin";
        const htmlAllowedHere =
            category === "homework" || (category === "resource" && isStaff);
        const allowedHere =
            ALLOWED_EXTENSIONS.has(ext) || (htmlAllowedHere && HOMEWORK_ONLY_EXTENSIONS.has(ext));
        if (!allowedHere) {
            return NextResponse.json(
                {
                    error: `এই ফাইল টাইপ গ্রহণযোগ্য নয় (${ext || "no extension"})। অনুমোদিত: ছবি, PDF, Word, Excel, PowerPoint, ZIP${htmlAllowedHere ? ", HTML, SVG, Markdown (.md)" : ""}।`,
                },
                { status: 400 }
            );
        }

        if (file.size > 100 * 1024 * 1024) {
            return NextResponse.json({ error: "File too large (Max 100MB)" }, { status: 400 });
        }

        const storageBase = getStorageBase();
        const timestamp = Date.now();
        const safeName = `${timestamp}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

        let storagePath: string;
        if (category === "homework") {
            storagePath = `uploads/homework/${sessionUser.id}/${safeName}`;
        } else if (category === "quiz") {
            storagePath = `uploads/quiz/${sessionUser.id}/${safeName}`;
        } else {
            const folder = subPath ? subPath.replace(/[^a-zA-Z0-9_]/g, "_") : "";
            storagePath = folder
                ? `uploads/resources/${folder}/${safeName}`
                : `uploads/resources/${safeName}`;
        }

        const absolutePath = path.join(storageBase, storagePath);
        const dir = path.dirname(absolutePath);

        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        const buffer = Buffer.from(await file.arrayBuffer());

        // The extension and the browser-supplied MIME type are both caller
        // input; the bytes are not. Reject a .png that is really a script.
        const signatureError =
            category === "homework" || (category === "resource" && htmlAllowedHere)
                ? // Staff-authored resource pages are not student code: the SQL
                  // scan false-positives on ordinary markup (e.g. href="#").
                  verifyHomeworkFile(buffer, file.name, { skipSqlScan: category === "resource" })
                : verifyFileSignature(buffer, file.name);
        if (signatureError) {
            return NextResponse.json({ error: signatureError }, { status: 400 });
        }

        const quotaError = checkUserQuota(sessionUser.id, buffer.length);
        if (quotaError) {
            return NextResponse.json({ error: quotaError }, { status: 413 });
        }

        // The browser resends this request when it never saw the answer.
        const save = async () => {
            await fs.promises.writeFile(absolutePath, buffer);
            console.log(`[Upload] ${category} saved → ${absolutePath}`);
            return { success: true, fileUrl: `/${storagePath}`, storagePath, fileName: file.name };
        };
        const requestId = formData.get("requestId");
        const result =
            typeof requestId === "string" && requestId
                ? await oncePerRequest(`${sessionUser.id}:${requestId}`, save)
                : await save();

        return NextResponse.json(result);

    } catch (error) {
        if (error instanceof UploadIncompleteError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        const msg = error instanceof Error ? error.message : String(error);
        console.error("[Upload] Error:", msg);
        return NextResponse.json({ error: `Upload failed: ${msg}` }, { status: 500 });
    }
}
