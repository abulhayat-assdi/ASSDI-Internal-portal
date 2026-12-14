import { hasRequiredPermission, isAdmin, type JWTPayload } from "@/lib/auth";

/**
 * Quiz sharing rule: every quiz is visible to all teachers/admins of the course.
 * Only its creator, an admin, or a teacher holding the "Manage Quiz" (admin_quiz)
 * permission may change it (settings, questions, publish, delete, grading,
 * result release, live hosting). Everyone else gets a read-only view.
 */
export function canManageAllQuizzes(user: JWTPayload): boolean {
    return isAdmin(user) || hasRequiredPermission(user, "admin_quiz");
}

export function canEditQuiz(user: JWTPayload, quiz: { createdByUid: string | null }): boolean {
    return canManageAllQuizzes(user) || (quiz.createdByUid != null && quiz.createdByUid === user.id);
}

export const QUIZ_READ_ONLY_ERROR = "এই কুইজটি শুধু দেখা যাবে — এডিট করতে পারবেন কুইজের নির্মাতা বা অ্যাডমিন অ্যাক্সেসধারী।";
