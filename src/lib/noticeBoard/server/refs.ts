import "server-only";
import type { NoticeCategory, Prisma } from "@prisma/client";
import { badRequest, conflict } from "./errors";

/** Active staff of a course: teachers + admins, not deleted, not the hidden super-admin shadow. */
export function staffWhere(courseId: string): Prisma.UserWhereInput {
    return { courseId, deletedAt: null, role: { in: ["teacher", "admin"] }, isSuperAdminShadow: false };
}

export async function allStaffIds(tx: Prisma.TransactionClient, courseId: string): Promise<string[]> {
    const rows = await tx.user.findMany({ where: staffWhere(courseId), select: { id: true } });
    return rows.map((r) => r.id);
}

/** id → displayName for the given ids; 400 if any id is not active staff of the course. */
export async function loadStaff(tx: Prisma.TransactionClient, courseId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const out = new Map<string, string>();
    if (!unique.length) return out;
    const rows = await tx.user.findMany({
        where: { ...staffWhere(courseId), id: { in: unique } },
        select: { id: true, displayName: true },
    });
    for (const r of rows) out.set(r.id, r.displayName);
    if (out.size !== unique.length) throw badRequest("নির্বাচিত একজন বা একাধিক স্টাফ এই কোর্সের সক্রিয় শিক্ষক/অ্যাডমিন নন।");
    return out;
}

/**
 * Like loadStaff, but silently drops ids that are not (or no longer) active
 * staff — for assignee/recipient lists sent back by the edit form, which may
 * still hold someone who was deleted or changed role since the event was made.
 */
export async function activeStaff(tx: Prisma.TransactionClient, courseId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const out = new Map<string, string>();
    if (!unique.length) return out;
    const rows = await tx.user.findMany({
        where: { ...staffWhere(courseId), id: { in: unique } },
        select: { id: true, displayName: true },
    });
    for (const r of rows) out.set(r.id, r.displayName);
    return out;
}

/** id → name for the given batch ids; 400 if any is not a batch of the course. */
export async function loadBatches(tx: Prisma.TransactionClient, courseId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const out = new Map<string, string>();
    if (!unique.length) return out;
    const rows = await tx.batch.findMany({ where: { courseId, id: { in: unique } }, select: { id: true, name: true } });
    for (const r of rows) out.set(r.id, r.name);
    if (out.size !== unique.length) throw badRequest("নির্বাচিত একটি ব্যাচ এই কোর্সে পাওয়া যায়নি।");
    return out;
}

/** The category, which must belong to the course; new use requires it not archived. */
export async function loadCategory(
    tx: Prisma.TransactionClient,
    courseId: string,
    categoryId: string,
    { allowArchived = false } = {},
): Promise<NoticeCategory> {
    const category = await tx.noticeCategory.findFirst({ where: { id: categoryId, courseId } });
    if (!category) throw badRequest("ক্যাটাগরি পাওয়া যায়নি।");
    if (category.archived && !allowArchived) throw conflict("এই ক্যাটাগরিটি আর্কাইভ করা হয়েছে, অন্য একটি বেছে নিন।");
    return category;
}
