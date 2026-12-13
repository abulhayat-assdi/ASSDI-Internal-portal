import { NextRequest, NextResponse } from "next/server";
import { getDisplayRoleLabel } from "@/lib/permissions";
import { errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { staffWhere } from "@/lib/noticeBoard/server/refs";
import type { StaffDTO } from "@/lib/noticeBoard/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET — active teachers + admins of the course, for the assignee / recipient pickers. */
export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const rows = await inCourse(user.courseId, (tx) =>
            tx.user.findMany({
                where: staffWhere(user.courseId),
                select: { id: true, displayName: true, email: true, role: true, permissions: true },
                orderBy: { displayName: "asc" },
            }),
        );
        const staff: StaffDTO[] = rows.map((u) => ({
            id: u.id,
            displayName: u.displayName,
            email: u.email,
            roleLabel: getDisplayRoleLabel(u.role, Array.isArray(u.permissions) ? (u.permissions as string[]) : []),
        }));
        return NextResponse.json({ staff });
    } catch (error) {
        return errorResponse(error, "staff");
    }
}
