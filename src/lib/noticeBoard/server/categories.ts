import "server-only";
import type { Prisma } from "@prisma/client";

/** Same set the migration seeds for existing courses (keep in sync). */
export const DEFAULT_CATEGORIES: { name: string; color: string; icon: string; sortOrder: number; isMeeting: boolean }[] = [
    { name: "আবেদন", color: "#0ea5e9", icon: "📝", sortOrder: 10, isMeeting: false },
    { name: "অনলাইন পরীক্ষা", color: "#8b5cf6", icon: "💻", sortOrder: 20, isMeeting: false },
    { name: "ভাইভা", color: "#d946ef", icon: "🎤", sortOrder: 30, isMeeting: false },
    { name: "ফলাফল প্রকাশ", color: "#f59e0b", icon: "📊", sortOrder: 40, isMeeting: false },
    { name: "ওরিয়েন্টেশন / ক্লাস শুরু", color: "#16a34a", icon: "🎓", sortOrder: 50, isMeeting: false },
    { name: "মিটিং", color: "#2563eb", icon: "🤝", sortOrder: 60, isMeeting: true },
    { name: "ছুটি", color: "#ef4444", icon: "🏖️", sortOrder: 70, isMeeting: false },
    { name: "সাধারণ নোটিশ", color: "#64748b", icon: "📢", sortOrder: 80, isMeeting: false },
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
        data: DEFAULT_CATEGORIES.map((c) => ({ ...c, courseId, isSystem: true })),
        skipDuplicates: true,
    });
}
