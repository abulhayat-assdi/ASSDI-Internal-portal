import "server-only";
import type { Prisma } from "@prisma/client";
import type { NoticeKind } from "../kinds";

/** Same set the migration seeds for existing courses (keep in sync). */
export const DEFAULT_CATEGORIES: { name: string; color: string; icon: string; sortOrder: number; kind: NoticeKind }[] = [
    { name: "Application", color: "#0ea5e9", icon: "📝", sortOrder: 10, kind: "application" },
    { name: "Online Exam", color: "#8b5cf6", icon: "💻", sortOrder: 20, kind: "exam" },
    { name: "Viva", color: "#d946ef", icon: "🎤", sortOrder: 30, kind: "event" },
    { name: "Result", color: "#f59e0b", icon: "📊", sortOrder: 40, kind: "result" },
    { name: "Orientation / Class Start", color: "#16a34a", icon: "🎓", sortOrder: 50, kind: "event" },
    { name: "Meeting", color: "#2563eb", icon: "🤝", sortOrder: 60, kind: "meeting" },
    { name: "Holiday", color: "#ef4444", icon: "🏖️", sortOrder: 70, kind: "holiday" },
    { name: "General Notice", color: "#64748b", icon: "📢", sortOrder: 80, kind: "notice" },
];

/**
 * Seeds the default categories for a course that has none yet (new courses).
 * Courses that already have any category are left alone, so renamed or
 * archived defaults are never re-created. Safe under concurrent calls.
 */
export async function ensureDefaultCategories(tx: Prisma.TransactionClient, courseId: string): Promise<void> {
    const existing = await tx.noticeCategory.count({ where: { courseId } });
    if (existing > 0) return;
    await tx.noticeCategory.createMany({
        data: DEFAULT_CATEGORIES.map((c) => ({ ...c, isMeeting: c.kind === "meeting", courseId, isSystem: true })),
        skipDuplicates: true,
    });
}
