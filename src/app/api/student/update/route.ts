import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isAdmin } from "@/lib/auth";
import { applyStudentChanges, RollClashError } from "@/lib/studentIdentity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PATCH /api/student/update — admin directly updates a student's batch record.
 * Body: { id } or { batchName, roll } to find the student, optional `newRoll`
 * to move them to another roll, plus any profile fields. Name/roll/phone
 * changes are carried into every table that copied them.
 */
export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !isAdmin(user) || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    try {
        const body = await req.json();
        const { id, batchName, roll, newRoll, ...changes } = body as Record<string, unknown>;

        if (!id && !(batchName && roll)) {
            return NextResponse.json({ error: "id or batchName+roll required" }, { status: 400 });
        }

        const { student, afterCommit } = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const found = id
                ? await tx.batchStudent.findFirst({ where: { id: String(id), courseId }, select: { id: true } })
                : await tx.batchStudent.findUnique({
                      where: { courseId_batchName_roll: { courseId, batchName: String(batchName), roll: String(roll) } },
                      select: { id: true },
                  });
            if (!found) return { student: null, afterCommit: null };
            const applied = await applyStudentChanges(tx, {
                courseId,
                studentId: found.id,
                changes,
                roll: typeof newRoll === "string" && newRoll.trim() ? newRoll : undefined,
            });
            const updated = await tx.batchStudent.findUnique({ where: { id: found.id } });
            return { student: updated, afterCommit: applied.afterCommit };
        });

        if (!student) return NextResponse.json({ error: "Student not found" }, { status: 404 });
        await afterCommit?.();
        return NextResponse.json(student);
    } catch (error) {
        if (error instanceof RollClashError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error("[Student Update PATCH]", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
