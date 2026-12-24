import "server-only";
import type { Prisma } from "@prisma/client";
import { withCourseContext } from "./db";

type Tx = Prisma.TransactionClient;

export type StudentNotificationType =
    | "homework"
    | "marks"
    | "comment"
    | "feedback"
    | "attendance"
    | "leave"
    | "quiz"
    | "result"
    | "notice"
    | "library"
    | "profile";

export interface StudentNotificationContent {
    type: StudentNotificationType;
    title: string;
    /** Lines shown under the title; empty ones are dropped. */
    lines?: (string | null | undefined | false)[];
    /** Page inside the portal it opens. */
    href?: string;
    /** What it is about. A second event about the same thing replaces the unread one. */
    refKey?: string;
}

/** Who gets it: one login, one roster row, or whole batches ("all" = every running batch). */
export type StudentTarget =
    | { userId: string }
    | { batchName: string; roll: string }
    | { batchNames: string[] | "all" };

const MAX_TITLE = 200;
const MAX_BODY = 600;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Login ids for a target. Batches follow the same rule as the emails in ./notifications: enrolled students only. */
async function targetUserIds(tx: Tx, courseId: string, target: StudentTarget): Promise<string[]> {
    const student = { courseId, role: "student" as const, deletedAt: null };
    if ("userId" in target) {
        const user = await tx.user.findFirst({ where: { ...student, id: target.userId }, select: { id: true } });
        return user ? [user.id] : [];
    }
    if ("roll" in target) {
        const users = await tx.user.findMany({
            where: { ...student, studentBatchName: target.batchName, studentRoll: target.roll },
            select: { id: true },
        });
        return users.map((u) => u.id);
    }

    const names = target.batchNames === "all" ? null : target.batchNames.map((n) => n.trim()).filter(Boolean);
    if (names && !names.length) return [];
    const roster = await tx.batchStudent.findMany({
        where: names
            ? { courseId, batchName: { in: names }, courseStatus: { in: ["Running", "Completed"] } }
            : { courseId, courseStatus: "Running", batchType: "Running", batch: { status: "active" } },
        select: { batchName: true, roll: true },
    });
    const enrolled = new Set(roster.map((r) => `${r.batchName}::${r.roll}`));
    const users = await tx.user.findMany({
        where: { ...student, ...(names ? { studentBatchName: { in: names } } : {}) },
        select: { id: true, studentBatchName: true, studentRoll: true },
    });
    return users.filter((u) => enrolled.has(`${u.studentBatchName}::${u.studentRoll}`)).map((u) => u.id);
}

/** Stores the notification for everyone in the target. Returns how many students got it. */
export async function createStudentNotification(
    courseId: string,
    target: StudentTarget,
    content: StudentNotificationContent
): Promise<number> {
    return withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const userIds = await targetUserIds(tx, courseId, target);
        if (!userIds.length) return 0;
        if (content.refKey) {
            await tx.studentNotification.deleteMany({
                where: { courseId, refKey: content.refKey, userId: { in: userIds }, readAt: null },
            });
        }
        const row = {
            courseId,
            type: content.type,
            title: clip(content.title.trim(), MAX_TITLE),
            body: clip((content.lines ?? []).filter(Boolean).join("\n"), MAX_BODY),
            href: content.href ?? null,
            refKey: content.refKey ?? null,
        };
        await tx.studentNotification.createMany({ data: userIds.map((userId) => ({ ...row, userId })) });
        return userIds.length;
    });
}

/**
 * Fire-and-forget version for request handlers: what the notification is
 * about has already been saved, so a failure here is logged, never surfaced.
 */
export function pushStudentNotification(
    courseId: string,
    target: StudentTarget,
    content: StudentNotificationContent
): void {
    void createStudentNotification(courseId, target, content).catch((error) => {
        console.error(`[student-notify] "${content.type}" failed:`, error instanceof Error ? error.message : error);
    });
}

/** Takes back notifications about something that was withdrawn or deleted. */
export async function removeStudentNotifications(tx: Tx, courseId: string, refKey: string): Promise<void> {
    await tx.studentNotification.deleteMany({ where: { courseId, refKey } });
}
