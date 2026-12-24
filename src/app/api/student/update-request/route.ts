import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isAdmin } from "@/lib/auth";
import {
    STUDENT_EDITABLE_FIELDS,
    currentFieldValue,
    isStudentEditableField,
    normalizePhone,
    tidyName,
    validateStudentChanges,
} from "@/lib/studentProfileFields";
import { applyStudentChanges, RollClashError } from "@/lib/studentIdentity";
import { pushStudentNotification } from "@/lib/studentNotifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/student/update-request
 *  - admin: every request of the course (?status=pending to filter)
 *  - student: their own requests, newest first
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const courseId = user.courseId;

    if (isAdmin(user)) {
        const status = new URL(req.url).searchParams.get("status");
        const requests = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.studentUpdateRequest.findMany({
                where: { courseId, ...(status ? { status } : {}) },
                orderBy: { submittedAt: "desc" },
            })
        );
        return NextResponse.json(requests);
    }

    if (user.role !== "student" || !user.studentBatchName || !user.studentRoll) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const mine = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.studentUpdateRequest.findMany({
            where: { courseId, studentBatchName: user.studentBatchName!, studentRoll: user.studentRoll! },
            orderBy: { submittedAt: "desc" },
            take: 10,
        })
    );
    return NextResponse.json(mine);
}

/**
 * POST /api/student/update-request — a student asks for corrections.
 * Body: { proposedChanges: { field: value } }. Roll and batch can't be
 * requested. Values are compared with the database (not the client's copy),
 * unchanged fields are dropped, and the result is merged into the student's
 * pending request so there is only ever one waiting for review.
 */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (user.role !== "student" || !user.studentBatchName || !user.studentRoll) {
        return NextResponse.json({ error: "Only students can request profile corrections" }, { status: 403 });
    }
    const courseId = user.courseId;
    const batchName = user.studentBatchName;
    const roll = user.studentRoll;

    let body: { proposedChanges?: Record<string, unknown> };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const submitted = body.proposedChanges && typeof body.proposedChanges === "object" ? body.proposedChanges : {};

    try {
        const result = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const student = await tx.batchStudent.findUnique({
                where: { courseId_batchName_roll: { courseId, batchName, roll } },
            });
            if (!student) return { status: 404, error: "Student profile not found" } as const;
            const current = student as unknown as Record<string, unknown>;

            // Only editable fields, trimmed, compared with what's stored.
            const changed: Record<string, string> = {};
            const reverted: string[] = [];
            // Both sides are normalised the same way, so a stored "01711-111111"
            // doesn't count as changed when the student didn't touch it.
            const canon = (key: string, v: string) =>
                key === "name" ? tidyName(v)
                : key === "phone" || key === "guardianPhone" ? normalizePhone(v)
                : key === "email" || key === "guardianEmail" ? v.trim().toLowerCase()
                : v.trim();
            for (const [key, raw] of Object.entries(submitted)) {
                if (!isStudentEditableField(key)) continue;
                const value = canon(key, String(raw ?? ""));
                if (value === canon(key, currentFieldValue(current, key))) reverted.push(key);
                else changed[key] = value;
            }

            const errors = validateStudentChanges(changed);
            if (errors.length) return { status: 400, error: errors.join(" ") } as const;

            const pending = await tx.studentUpdateRequest.findFirst({
                where: { courseId, studentBatchName: batchName, studentRoll: roll, status: "pending" },
                orderBy: { submittedAt: "desc" },
            });

            const merged: Record<string, string> = {
                ...((pending?.proposedChanges as Record<string, string>) ?? {}),
                ...changed,
            };
            for (const k of reverted) delete merged[k];

            if (Object.keys(merged).length === 0) {
                if (pending) await tx.studentUpdateRequest.delete({ where: { id: pending.id } });
                return { status: 400, error: "কোনো পরিবর্তন হয়নি। অন্তত একটি তথ্য পরিবর্তন করে Submit করুন।" } as const;
            }

            const currentData: Record<string, string> = {};
            for (const k of STUDENT_EDITABLE_FIELDS) {
                if (k in merged) currentData[k] = currentFieldValue(current, k);
            }

            const data = {
                studentName: student.name,
                proposedChanges: merged,
                currentData,
                submittedAt: new Date(),
            };
            const saved = pending
                ? await tx.studentUpdateRequest.update({ where: { id: pending.id }, data })
                : await tx.studentUpdateRequest.create({
                      data: {
                          ...data,
                          courseId,
                          studentUid: user.id,
                          studentBatchName: batchName,
                          studentRoll: roll,
                          status: "pending",
                      },
                  });
            return { status: 201, id: saved.id } as const;
        });

        if (result.status !== 201) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({ id: result.id, success: true }, { status: 201 });
    } catch (error) {
        console.error("[UpdateRequest POST]", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}

/**
 * PATCH /api/student/update-request — admin approves or rejects.
 * Body: { requestIds: string[] (or requestId), action: "approve"|"reject", adminNote? }
 * Each request is applied in its own transaction, so one bad request
 * doesn't block the rest of a bulk approval.
 */
export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !isAdmin(user) || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    let body: { requestId?: string; requestIds?: string[]; action?: string; adminNote?: string; reviewerName?: string };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const ids = Array.from(new Set([...(body.requestIds ?? []), ...(body.requestId ? [body.requestId] : [])])).filter(Boolean);
    const action = body.action;
    if (!ids.length || (action !== "approve" && action !== "reject")) {
        return NextResponse.json({ error: "requestIds and a valid action are required" }, { status: 400 });
    }
    const reviewer = user.displayName || body.reviewerName || "Admin";

    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of ids) {
        try {
            const outcome = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
                const request = await tx.studentUpdateRequest.findFirst({ where: { id, courseId } });
                if (!request) return { ok: false as const, error: "Not found" };
                if (request.status !== "pending") return { ok: false as const, error: `Already ${request.status}` };

                let afterCommit: (() => Promise<void>) | null = null;
                if (action === "approve") {
                    const student = await tx.batchStudent.findUnique({
                        where: {
                            courseId_batchName_roll: {
                                courseId,
                                batchName: request.studentBatchName,
                                roll: request.studentRoll,
                            },
                        },
                        select: { id: true },
                    });
                    if (!student) return { ok: false as const, error: "Student no longer in this batch" };
                    const changes = (request.proposedChanges ?? {}) as Record<string, unknown>;
                    const applied = await applyStudentChanges(tx, {
                        courseId,
                        studentId: student.id,
                        changes,
                        confirmName: "name" in changes,
                    });
                    afterCommit = applied.afterCommit;
                }

                await tx.studentUpdateRequest.update({
                    where: { id },
                    data: {
                        status: action === "approve" ? "approved" : "rejected",
                        reviewedBy: reviewer,
                        reviewedAt: new Date(),
                        adminNote: action === "reject" ? body.adminNote?.trim() || null : null,
                    },
                });
                return { ok: true as const, afterCommit, studentUid: request.studentUid };
            });
            if (outcome.ok && outcome.afterCommit) await outcome.afterCommit();
            if (outcome.ok) {
                const note = action === "reject" ? body.adminNote?.trim() : "";
                pushStudentNotification(courseId, { userId: outcome.studentUid }, {
                    type: "profile",
                    title: action === "approve" ? "প্রোফাইল সংশোধনের আবেদন মঞ্জুর হয়েছে" : "প্রোফাইল সংশোধনের আবেদন নাকচ হয়েছে",
                    lines: [note && `মন্তব্য: ${note}`],
                    href: "/student-dashboard/profile",
                    refKey: `profile:${id}`,
                });
            }
            results.push({ id, ok: outcome.ok, error: outcome.ok ? undefined : outcome.error });
        } catch (error) {
            console.error("[UpdateRequest PATCH]", id, error);
            results.push({
                id,
                ok: false,
                error: error instanceof RollClashError ? error.message : "Failed to apply",
            });
        }
    }

    const done = results.filter((r) => r.ok).length;
    if (ids.length === 1 && done === 0) {
        return NextResponse.json({ error: results[0].error, results }, { status: 400 });
    }
    return NextResponse.json({ success: true, done, failed: ids.length - done, results });
}
