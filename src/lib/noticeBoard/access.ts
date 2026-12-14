import type { JWTPayload } from "@/lib/auth";
import { hasRequiredPermission, isTeacherOrAdmin } from "@/lib/auth";

/** Any staff member of a course (teacher / admin / super admin) may view the board. Students never. */
export function canViewNoticeBoard(user: JWTPayload | null | undefined): user is JWTPayload {
    return Boolean(user && user.courseId && isTeacherOrAdmin(user));
}

/** Writes (create / adjust / complete / cancel / categories / templates) need notice_board_manage. */
export function canManageNoticeBoard(user: JWTPayload | null | undefined): user is JWTPayload {
    return canViewNoticeBoard(user) && hasRequiredPermission(user, "notice_board_manage");
}
