import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isTeacherOrAdmin } from "@/lib/auth";
import { loadRunningBatches } from "@/lib/batchOptionsServer";
import { countClasses } from "@/lib/classCounts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/schedule/class-counts
 * Classes taken in each running batch, per subject, counted from the Teacher
 * Attendance entries. Nothing is stored: adding, editing or deleting an entry
 * changes the count by itself.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !isTeacherOrAdmin(user) || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    try {
        const counts = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const batches = await loadRunningBatches(tx, courseId);
            const logs = await tx.teacherClassLog.findMany({
                where: { courseId, batchId: { in: batches.map((b) => b.id) } },
                select: { batchId: true, subjectName: true, topic: true, subject: { select: { name: true } } },
                orderBy: [{ date: "asc" }, { startTime: "asc" }],
            });
            // A renamed subject shows its current name.
            return countClasses(batches, logs.map((l) => ({ ...l, subjectName: l.subject?.name ?? l.subjectName })));
        });
        return NextResponse.json(counts);
    } catch (error) {
        console.error("[class-counts GET]", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
