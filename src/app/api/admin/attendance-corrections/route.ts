export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin } from "@/lib/auth";
import { ATTENDANCE_LABELS, ATTENDANCE_STATUSES, dhakaTime } from "@/lib/attendance";
import { sessionLabel } from "@/lib/attendanceReport";
import { logActivity } from "@/lib/activityLog";
import { notifyStudentOfAttendanceCorrection } from "@/lib/notifications";

/** Deciding a correction changes the record the report is built from, so it sits with the report permission. */
function canReview(user: Parameters<typeof isAdmin>[0]) {
    return isAdmin(user) || hasRequiredPermission(user, "admin_attendance");
}

const decideSchema = z
    .object({
        id: z.string().min(1),
        decision: z.enum(["APPROVED", "REJECTED"]),
        // What the day becomes on approval. The reviewer must choose it
        // (the screen pre-selects Late); it need not match what was asked.
        approvedStatus: z.enum(ATTENDANCE_STATUSES).optional(),
        reviewNote: z.string().trim().max(300).default(""),
    })
    .refine((d) => d.decision !== "APPROVED" || d.approvedStatus, {
        message: "মঞ্জুর করার আগে হাজিরার স্ট্যাটাস বেছে নিন।",
        path: ["approvedStatus"],
    });

/**
 * GET /api/admin/attendance-corrections?status=PENDING|APPROVED|REJECTED|ALL
 *
 * Students' attendance correction requests for the review screen.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canReview(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const statusParam = new URL(req.url).searchParams.get("status") ?? "PENDING";
    const status =
        statusParam === "PENDING" || statusParam === "APPROVED" || statusParam === "REJECTED"
            ? statusParam
            : null;

    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const [requests, pendingCount] = await Promise.all([
            tx.attendanceCorrectionRequest.findMany({
                where: { courseId, ...(status ? { status } : {}) },
                // Oldest first while waiting (first come, first served);
                // newest first once it is history.
                orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
                take: 500,
                include: { session: { select: { kind: true, subject: true, takenAt: true, takenByName: true } } },
            }),
            tx.attendanceCorrectionRequest.count({ where: { courseId, status: "PENDING" } }),
        ]);
        // A student may apply again after a rejection: show the reviewer what was said last time.
        const rejected = requests.length
            ? await tx.attendanceCorrectionRequest.findMany({
                  where: { courseId, status: "REJECTED", sessionId: { in: [...new Set(requests.map((r) => r.sessionId))] } },
                  orderBy: { createdAt: "desc" },
                  select: { sessionId: true, studentId: true, createdAt: true, reviewNote: true, reviewedByName: true },
              })
            : [];
        // A day can hold several sessions: say which one each request is about.
        const out = requests.map(({ session, ...r }) => ({
            ...r,
            earlierRejections: rejected
                .filter((x) => x.sessionId === r.sessionId && x.studentId === r.studentId && x.createdAt < r.createdAt)
                .map(({ reviewNote, reviewedByName }) => ({ reviewNote, reviewedByName })),
            kind: session?.kind ?? null,
            subject: session?.subject ?? null,
            takenAt: session?.takenAt ?? null,
            time: session ? dhakaTime(session.takenAt) : null,
            takenByName: session?.takenByName ?? null,
        }));
        return NextResponse.json({ requests: out, pendingCount });
    });
}

/**
 * PATCH /api/admin/attendance-corrections — approve or reject one request.
 *
 * Approving rewrites the student's record for that roll call in the same
 * transaction, so the request can never say "approved" over an unchanged day.
 */
export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || !canReview(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const parsed = decideSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "ইনপুট সঠিক নয়।" },
            { status: 400 }
        );
    }
    const { id, decision, reviewNote } = parsed.data;
    const approved = decision === "APPROVED";
    const approvedStatus = approved ? parsed.data.approvedStatus! : null;

    try {
        const result = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            // Claim it only while it is still pending: two reviewers clicking
            // at once must not both decide the same request.
            const claimed = await tx.attendanceCorrectionRequest.updateMany({
                where: { id, courseId, status: "PENDING" },
                data: {
                    status: decision,
                    approvedStatus,
                    reviewNote: reviewNote || null,
                    reviewedByUid: user.id,
                    reviewedByName: user.displayName,
                    reviewedAt: new Date(),
                },
            });
            const request = await tx.attendanceCorrectionRequest.findFirst({
                where: { id, courseId },
                include: { session: { select: { kind: true, subject: true, takenAt: true } } },
            });
            if (!request) return { error: "আবেদনটি পাওয়া যায়নি।", status: 404 as const };
            if (claimed.count === 0) {
                return { error: "এই আবেদনের সিদ্ধান্ত আগেই দেওয়া হয়েছে।", status: 409 as const };
            }

            if (approvedStatus) {
                await tx.attendanceRecord.upsert({
                    where: { sessionId_studentId: { sessionId: request.sessionId, studentId: request.studentId } },
                    update: { status: approvedStatus },
                    // The roll call was re-saved without this student in the
                    // meantime; the approval still stands.
                    create: {
                        courseId,
                        sessionId: request.sessionId,
                        studentId: request.studentId,
                        roll: request.roll,
                        studentName: request.studentName,
                        status: approvedStatus,
                    },
                });
            }

            await logActivity(tx, {
                courseId,
                actorUid: user.id,
                actorRole: user.role === "teacher" ? "TEACHER" : "ADMIN",
                actionType: approved ? "ATTENDANCE_CORRECTION_APPROVED" : "ATTENDANCE_CORRECTION_REJECTED",
                targetType: "attendance_correction_request",
                targetId: request.id,
                description: `${user.displayName} ${request.batchName} ব্যাচের রোল ${request.roll}-এর ${request.date} তারিখের ${sessionLabel({ kind: request.session.kind, subject: request.session.subject, time: dhakaTime(request.session.takenAt) })} সেশনের হাজিরা সংশোধনের আবেদন ${
                    approvedStatus ? `"${ATTENDANCE_LABELS[approvedStatus]}" হিসেবে মঞ্জুর` : "নাকচ"
                } করেছেন`,
            });

            const { session, ...plain } = request;
            return { request: plain, session };
        });

        if ("error" in result) {
            return NextResponse.json({ error: result.error }, { status: result.status });
        }

        // The student asked and is waiting on the answer — tell them, without
        // making the reviewer wait on the mail server.
        notifyStudentOfAttendanceCorrection({
            sessionId: result.request.sessionId,
            courseId,
            batchName: result.request.batchName,
            roll: result.request.roll,
            studentName: result.request.studentName,
            approved,
            // The mail says which session of the day it was.
            date: `${result.request.date} · ${sessionLabel({
                kind: result.session.kind,
                subject: result.session.subject,
                time: dhakaTime(result.session.takenAt),
            })}`,
            appliedLabel: approvedStatus ? ATTENDANCE_LABELS[approvedStatus] : null,
            reviewNote: result.request.reviewNote,
        });

        return NextResponse.json({ request: result.request });
    } catch (error) {
        console.error("Failed to decide attendance correction request:", error);
        return NextResponse.json({ error: "সিদ্ধান্ত সেভ করা যায়নি।" }, { status: 500 });
    }
}
