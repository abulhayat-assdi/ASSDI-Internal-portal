import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, hasRequiredPermission, isAdmin, isTeacherOrAdmin } from "@/lib/auth";
import { centralLibraryBadge, staffLibraryBadge, studentLibraryBadge } from "@/lib/library/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/notifications/counts
 * Returns notification counts for the sidebar based on last visited timestamps.
 * Query params: lastVisited_<path>=<timestamp_ms>
 */
export async function GET(req: NextRequest) {
    try {
        const user = await getSessionUser(req);
        if (!user || !user.courseId) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }
        const courseId = user.courseId;

        const { searchParams } = new URL(req.url);
        const role = user.role;

        // Helper to get timestamp from query
        const getTs = (path: string) => {
            const val = searchParams.get(`lastVisited_${path}`);
            return val ? new Date(parseInt(val, 10)) : new Date(Date.now() - 24 * 60 * 60 * 1000);
        };

        const counts = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            const counts: Record<string, number> = {};

            // 1. Homework Submissions (Teacher/Admin)
            if (isAdmin(user) || role === "teacher") {
                const ts = getTs("/dashboard/homework");
                const where: any = {
                    courseId,
                    submittedAt: { gt: ts }
                };

                // Teachers only see their own homework
                if (role === "teacher") {
                    where.teacherName = user.displayName;
                }

                counts["/dashboard/homework"] = await tx.homeworkSubmission.count({ where });
            }

            // 2. Admin Manage Homework
            if (isAdmin(user)) {
                const ts = getTs("/dashboard/admin/manage-homework");
                counts["/dashboard/admin/manage-homework"] = await tx.homeworkSubmission.count({
                    where: { courseId, submittedAt: { gt: ts } }
                });
            }

            // 3. Contact Messages / Live Support (Admin & Teachers with access)
            // Uses ChatThread unreadCountAdmin — not legacy ContactMessage table
            if (isAdmin(user) || role === "teacher") {
                const chatUnread = await tx.chatThread.count({
                    where: { courseId, unreadCountAdmin: { gt: 0 } }
                });
                counts["/dashboard/admin/contact-messages"] = chatUnread;
                counts["/dashboard/messages"] = chatUnread;
            }

            // 4. Feedback — unread count (Admin & Teacher)
            if (isTeacherOrAdmin(user)) {
                counts["/dashboard/feedback"] = await tx.feedback.count({
                    where: { courseId, isRead: false }
                });
            }

            // 4b. Feedback — student: replies not opened yet
            if (role === "student") {
                counts["/student-dashboard/feedback"] = await tx.feedback.count({
                    where: { courseId, studentUid: user.id, replyText: { not: null }, replySeenAt: null },
                });
            }

            // 5. Leave status — leaves approved since the teacher last looked
            if (isTeacherOrAdmin(user)) {
                counts["/dashboard/leave-status"] = await tx.studentLeaveRequest.count({
                    where: { courseId, status: "APPROVED", updatedAt: { gt: getTs("/dashboard/leave-status") } },
                });
            }

            // 5b. Notice board — programs added since the staff member last opened the board (not their own)
            if (isTeacherOrAdmin(user)) {
                counts["/dashboard/notice-board"] = await tx.noticeEvent.count({
                    where: {
                        courseId,
                        createdAt: { gt: getTs("/dashboard/notice-board") },
                        OR: [{ createdById: null }, { createdById: { not: user.id } }],
                    },
                });
            }

            // 6. Competitions — correction requests still waiting for a decision
            if (isTeacherOrAdmin(user) && hasRequiredPermission(user, "admin_competitions")) {
                counts["/dashboard/competitions"] = await tx.competitionCorrectionRequest.count({
                    where: { courseId, status: "pending" },
                });
            }

            // 7. Attendance correction requests waiting on a decision
            if (isAdmin(user) || hasRequiredPermission(user, "admin_attendance")) {
                counts["/dashboard/admin/attendance-report/requests"] = await tx.attendanceCorrectionRequest.count({
                    where: { courseId, status: "PENDING" },
                });
            }

            // 8. Book library — staff: requests waiting; student: news since last visit + overdue
            if (isTeacherOrAdmin(user) && hasRequiredPermission(user, "admin_library")) {
                counts["/dashboard/admin/library"] = await staffLibraryBadge(tx, courseId);
            }
            if (isAdmin(user) && hasRequiredPermission(user, "library_central")) {
                counts["/dashboard/admin/library-central"] = await centralLibraryBadge(tx, courseId);
            }
            if (role === "student") {
                counts["/student-dashboard/library"] = await studentLibraryBadge(
                    tx,
                    courseId,
                    user.id,
                    getTs("/student-dashboard/library")
                );
            }

            return counts;
        });

        return NextResponse.json({ counts });
    } catch (error) {
        console.error("Failed to fetch notification counts:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
