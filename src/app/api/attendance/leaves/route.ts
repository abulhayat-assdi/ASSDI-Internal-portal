export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin } from "@/lib/auth";
import { isValidDate, today } from "@/lib/attendance";
import { presenceMoment } from "@/lib/attendanceSession";
import { isLeavePortalActive, presenceAt } from "@/lib/leavePortal/feed";

type AwayItem = { studentId: string; status: "EXCUSED" | "FIELD" | "LATE" };

/**
 * GET /api/attendance/leaves?batchName=&date=
 *
 * → `{ items: [{ studentId, status: 'EXCUSED' | 'FIELD' | 'LATE' }], source: 'leave_portal' | 'local' }`
 *
 * The batch's students who are away for a roll call on `date`. The roll-call
 * screen pre-marks them; the teacher can still override any of them.
 *
 * - Leave portal on for the course: whoever has a granted leave covering now
 *   (or at midday, for a past date), whether or not they have scanned out yet
 *   — Official (bulk) leave → FIELD, personal
 *   leave → EXCUSED, still outside after the leave ended → LATE.
 * - Otherwise: students with an APPROVED leave covering `date` → EXCUSED.
 */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (
        !user ||
        !user.courseId ||
        !(isAdmin(user) || hasRequiredPermission(user, "attendance") || hasRequiredPermission(user, "admin_attendance"))
    ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const { searchParams } = new URL(req.url);
    const batchName = searchParams.get("batchName");
    const date = searchParams.get("date");
    if (!batchName || !isValidDate(date)) {
        return NextResponse.json({ error: "batchName and date (YYYY-MM-DD) are required" }, { status: 400 });
    }

    if (await isLeavePortalActive(courseId)) {
        const batch = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.batch.findFirst({ where: { courseId, name: batchName }, select: { id: true } })
        );
        if (!batch) return NextResponse.json({ items: [], source: "leave_portal" });
        const away = await presenceAt(courseId, batch.id, presenceMoment(date, today()));
        const items: AwayItem[] = [...away].map(([studentId, status]) => ({ studentId, status }));
        return NextResponse.json({ items, source: "leave_portal" });
    }

    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const leaves = await tx.studentLeaveRequest.findMany({
            where: {
                courseId,
                studentBatchName: batchName,
                status: "APPROVED",
                startDate: { lte: date },
                endDate: { gte: date },
            },
            select: { studentRoll: true },
        });
        if (leaves.length === 0) return NextResponse.json({ items: [], source: "local" });

        const students = await tx.batchStudent.findMany({
            where: { courseId, batchName, roll: { in: leaves.map((l) => l.studentRoll) } },
            select: { id: true },
        });
        const items: AwayItem[] = students.map((s) => ({ studentId: s.id, status: "EXCUSED" }));
        return NextResponse.json({ items, source: "local" });
    });
}
