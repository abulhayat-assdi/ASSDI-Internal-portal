import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { isEnglishName } from "@/lib/studentProfileFields";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/student/name-confirm — the student says the name on record is
 * already their correct name in English. Allowed only when it is written in
 * English letters; otherwise they have to send a correction for approval.
 */
export async function POST(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !user.courseId || user.role !== "student" || !user.studentBatchName || !user.studentRoll) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const courseId = user.courseId;
    const where = {
        courseId_batchName_roll: { courseId, batchName: user.studentBatchName, roll: user.studentRoll },
    };

    const result = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const student = await tx.batchStudent.findUnique({ where, select: { name: true, nameConfirmedAt: true } });
        if (!student) return { status: 404, error: "Student profile not found" } as const;
        if (!isEnglishName(student.name)) {
            return { status: 400, error: "বর্তমান নামটি ইংরেজিতে নেই। ইংরেজিতে নাম লিখে Submit করুন।" } as const;
        }
        if (!student.nameConfirmedAt) {
            await tx.batchStudent.update({ where, data: { nameConfirmedAt: new Date() } });
        }
        return { status: 200 } as const;
    });

    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
}
