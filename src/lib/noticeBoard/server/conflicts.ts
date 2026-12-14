import "server-only";
import type { Prisma } from "@prisma/client";
import { withCourseContext } from "@/lib/db";
import { leavePortalActive, USABLE_STATUSES } from "@/lib/leavePortal/accounts";
import { selectIn } from "@/lib/leavePortal/client";
import { DAY_MS, enDate, enRange, type TimeRange } from "../time";
import type { ConflictDTO } from "../types";
import { rangeBounds } from "./timeInput";

/**
 * Programs (not cancelled) whose time overlaps `range`. Overlap uses the same
 * [start, effectiveEnd) rule as the board (all-day = whole Dhaka days).
 */
export async function overlapConflicts(
    tx: Prisma.TransactionClient,
    courseId: string,
    range: TimeRange,
    excludeEventId?: string | null,
): Promise<ConflictDTO[]> {
    const { start, end } = rangeBounds(range);
    const slack = new Date(start.getTime() - DAY_MS);
    const rows = await tx.noticeEvent.findMany({
        where: {
            courseId,
            status: { not: "cancelled" },
            ...(excludeEventId ? { id: { not: excludeEventId } } : {}),
            startAt: { lt: end },
            OR: [{ startAt: { gte: slack } }, { endAt: { gte: slack } }],
        },
        select: { id: true, title: true, startAt: true, endAt: true, allDay: true },
        orderBy: { startAt: "asc" },
        take: 200,
    });
    return rows
        .filter((r) => {
            const b = rangeBounds(r);
            return b.start < end && start < b.end;
        })
        .slice(0, 20)
        .map((r) => ({
            kind: "overlap" as const,
            eventId: r.id,
            message: `Another program is at the same time: "${r.title}" (${enRange(r)})`,
        }));
}

interface LpStaffLeave {
    id: string;
    student_id: string;
    status: string;
    start_at: string;
    end_at: string;
}

/**
 * Staff on approved leave during `range`.
 *
 * The portal itself has no staff-leave model (StudentLeaveRequest is students
 * only). Staff leave lives in the external Leave Portal (Gate-Access-Portal):
 * our teachers/admins are linked to leave-portal Teacher/Incharge profiles via
 * LeavePortalAccount (kind teacher|incharge), and their leave requests sit in
 * the same `leave_requests` table keyed by profile id. So: when the course has
 * the leave portal on, look up the linked profiles of `userIds` and report any
 * approved/completed leave overlapping the range. Best effort — if the leave
 * portal is off, not configured or unreachable, no leave conflicts are returned.
 */
export async function leaveConflicts(courseId: string, range: TimeRange, userIds: string[]): Promise<ConflictDTO[]> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return [];
    try {
        if (!(await leavePortalActive(courseId))) return [];
        const accounts = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.leavePortalAccount.findMany({
                where: {
                    courseId,
                    kind: { in: ["teacher", "incharge"] },
                    userId: { in: unique },
                    lpUserId: { not: null },
                    status: { in: USABLE_STATUSES },
                },
                select: { userId: true, lpUserId: true },
            }),
        );
        if (!accounts.length) return [];
        const byLp = new Map<string, string>();
        for (const a of accounts) if (a.userId && a.lpUserId) byLp.set(a.lpUserId, a.userId);

        const { start, end } = rangeBounds(range);
        const leaves = await selectIn<LpStaffLeave>("leave_requests", "student_id", [...byLp.keys()], [
            ["select", "id,student_id,status,start_at,end_at"],
            ["status", "in.(approved,completed)"],
            ["start_at", `lt.${end.toISOString()}`],
            ["end_at", `gt.${start.toISOString()}`],
        ]);
        if (!leaves.length) return [];

        const names = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.user.findMany({ where: { courseId, id: { in: [...new Set(leaves.map((l) => byLp.get(l.student_id)!).filter(Boolean))] } }, select: { id: true, displayName: true } }),
        );
        const nameOf = new Map(names.map((n) => [n.id, n.displayName]));
        const seen = new Set<string>();
        const out: ConflictDTO[] = [];
        for (const l of leaves) {
            const userId = byLp.get(l.student_id);
            if (!userId || seen.has(userId)) continue;
            seen.add(userId);
            const from = new Date(l.start_at);
            const to = new Date(new Date(l.end_at).getTime() - 1);
            const days = enDate(from) === enDate(to) ? enDate(from) : `${enDate(from)} – ${enDate(to)}`;
            out.push({
                kind: "leave",
                userId,
                message: `${nameOf.get(userId) ?? "A staff member"} is on leave at this time (${days})`,
            });
        }
        return out;
    } catch (error) {
        console.warn("[notice-board] leave conflict check skipped:", error instanceof Error ? error.message : error);
        return [];
    }
}
