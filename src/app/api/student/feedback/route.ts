import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
    MAX_FEEDBACK_FILES,
    MAX_FEEDBACK_FILE_BYTES,
    ownAttachments,
    parseAttachments,
    type StoredFeedbackAttachment,
} from "@/lib/feedbackFiles";
import { FeedbackFileError, removeFeedbackFiles, saveFeedbackFiles } from "@/lib/feedbackStorage";
import { readUploadForm } from "@/lib/uploads/server";
import { HOUR, limitFromEnv, rateLimitByIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CATEGORIES = ["CourseContent", "Teacher", "Facilities", "Administration", "Other"] as const;
type Category = (typeof CATEGORIES)[number];

/** Total a single student may have attached across all their feedback. */
const STUDENT_FILES_QUOTA_BYTES = 100 * 1024 * 1024;
/** Every file at its limit, plus room for the text fields and multipart framing. */
const MAX_BODY_BYTES = MAX_FEEDBACK_FILES * MAX_FEEDBACK_FILE_BYTES + 1024 * 1024;

/** GET /api/student/feedback — the student's own feedback with the replies to it. */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || user.role !== "student" || !user.courseId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const courseId = user.courseId;

    const items = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.feedback.findMany({
            where: { courseId, studentUid: user.id },
            select: {
                id: true,
                category: true,
                message: true,
                rating: true,
                createdAt: true,
                attachments: true,
                replyText: true,
                repliedAt: true,
                replySeenAt: true,
                form: { select: { title: true } },
            },
            orderBy: { createdAt: "desc" },
        })
    );

    return NextResponse.json(
        items.map(({ form, replySeenAt, ...i }) => ({
            ...i,
            attachments: ownAttachments(i.attachments),
            formTitle: form?.title ?? null,
            isNewReply: !!i.replyText && !replySeenAt,
        }))
    );
}

/** PATCH /api/student/feedback — the student has opened these replies ({ seenIds }). */
export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || user.role !== "student" || !user.courseId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const courseId = user.courseId;
    const body = await req.json().catch(() => null);
    const ids = Array.isArray(body?.seenIds) ? body.seenIds.filter((x: unknown) => typeof x === "string").slice(0, 500) : [];
    if (ids.length) {
        await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.feedback.updateMany({
                where: { id: { in: ids }, courseId, studentUid: user.id, replyText: { not: null }, replySeenAt: null },
                data: { replySeenAt: new Date() },
            })
        );
    }
    return NextResponse.json({ success: true });
}

/** POST /api/student/feedback — a signed-in student submits course feedback. */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || user.role !== "student" || !user.courseId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const limited = rateLimitByIp(req, "student-feedback", limitFromEnv("STUDENT_FEEDBACK", 30), HOUR);
    if (limited) return limited;

    const courseId = user.courseId;

    if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) {
        return NextResponse.json({ error: "ফাইলগুলো অনেক বড়। প্রতিটি ফাইল সর্বোচ্চ ৫ MB হতে পারবে।" }, { status: 413 });
    }

    let saved: StoredFeedbackAttachment[] = [];
    try {
        // Multipart when files are attached; plain JSON still works without them.
        let body: Record<string, any>;
        let files: File[] = [];
        if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
            const form = await readUploadForm(req, user.id);
            files = form.getAll("files").filter((f): f is File => f instanceof File);
            body = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
        } else {
            body = await req.json();
        }
        const { category, message, rating, formId } = body;
        if (files.length > MAX_FEEDBACK_FILES) {
            return NextResponse.json({ error: `সর্বোচ্চ ${MAX_FEEDBACK_FILES}টি ফাইল দেওয়া যাবে।` }, { status: 400 });
        }

        if (!message || typeof message !== "string" || !message.trim()) {
            return NextResponse.json({ error: "Message is required" }, { status: 400 });
        }
        const cat: Category = CATEGORIES.includes(category) ? category : "Other";
        const ratingNum = Number(rating);
        const safeRating = Number.isFinite(ratingNum) ? Math.min(5, Math.max(1, Math.round(ratingNum))) : 5;

        const batchName = user.studentBatchName || "";

        if (files.length) {
            const mine = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
                tx.feedback.findMany({ where: { courseId, studentUid: user.id }, select: { attachments: true } })
            );
            const used = mine.flatMap((f) => parseAttachments(f.attachments)).reduce((n, a) => n + a.size, 0);
            if (used + files.reduce((n, f) => n + f.size, 0) > STUDENT_FILES_QUOTA_BYTES) {
                return NextResponse.json({ error: "আপনার ফাইলের মোট সীমা (১০০ MB) পূর্ণ। ফাইল ছাড়া ফিডব্যাক দিন।" }, { status: 413 });
            }
            saved = await saveFeedbackFiles(courseId, files);
        }

        const item = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const batch = batchName
                ? await tx.batch.findFirst({ where: { courseId, name: batchName }, select: { id: true } })
                : null;

            let form: { id: string } | null = null;
            if (formId) {
                form = await tx.feedbackForm.findFirst({
                    where: { id: String(formId), courseId, isOpen: true },
                    select: { id: true },
                });
                if (!form) return null;
            }

            return tx.feedback.create({
                data: {
                    courseId,
                    studentUid: user.id,
                    studentName: user.displayName || "",
                    studentRoll: user.studentRoll || "",
                    batchId: batch?.id || null,
                    batchName,
                    formId: form?.id ?? null,
                    category: cat,
                    message: message.trim(),
                    rating: safeRating,
                    attachments: saved as unknown as Prisma.InputJsonValue,
                },
                select: { id: true },
            });
        });

        if (!item) {
            await removeFeedbackFiles(saved);
            return NextResponse.json({ error: "This feedback form is closed." }, { status: 400 });
        }
        return NextResponse.json({ id: item.id, success: true }, { status: 201 });
    } catch (error) {
        if (error instanceof FeedbackFileError) return NextResponse.json({ error: error.message }, { status: 400 });
        await removeFeedbackFiles(saved);
        console.error("[Student Feedback POST]", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
