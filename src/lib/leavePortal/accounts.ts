import 'server-only';
import { withCourseContext } from '@/lib/db';
import { getCourseById } from '@/lib/course';
import { isFeatureEnabled } from '@/lib/features';
import { isConfigured } from './config';

export const LEAVE_PORTAL_FEATURE = 'leave_portal';

export type AccountStatus = 'LINKED' | 'CREATED' | 'ERROR';
export const USABLE_STATUSES: AccountStatus[] = ['LINKED', 'CREATED'];

/** Env configured AND the course has `leave_portal` on. */
export async function leavePortalActive(courseId: string): Promise<boolean> {
    if (!courseId || !isConfigured()) return false;
    const course = await getCourseById(courseId);
    return Boolean(course && isFeatureEnabled(course.settings, LEAVE_PORTAL_FEATURE));
}

/** batch_students.id → leave-portal profile id, for usable (linked/created) student accounts. */
export async function linkedStudents(courseId: string, batchStudentIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (batchStudentIds.length === 0) return out;
    const rows = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.leavePortalAccount.findMany({
            where: {
                courseId,
                kind: 'student',
                batchStudentId: { in: [...new Set(batchStudentIds)] },
                lpUserId: { not: null },
                status: { in: USABLE_STATUSES },
            },
            select: { batchStudentId: true, lpUserId: true },
        }),
    );
    for (const r of rows) if (r.batchStudentId && r.lpUserId) out.set(r.batchStudentId, r.lpUserId);
    return out;
}

/** Linked students of one of our batches, only when that batch's map is enabled. */
export async function linkedStudentsOfBatch(courseId: string, batchId: string): Promise<Map<string, string>> {
    const ids = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const map = await tx.leavePortalBatchMap.findFirst({ where: { courseId, batchId, enabled: true }, select: { id: true } });
        if (!map) return [] as string[];
        const students = await tx.batchStudent.findMany({ where: { courseId, batchId }, select: { id: true } });
        return students.map((s) => s.id);
    });
    return linkedStudents(courseId, ids);
}

/** Reverse a batchStudentId → lpUserId map. */
export function invert(map: Map<string, string>): Map<string, string> {
    const out = new Map<string, string>();
    for (const [k, v] of map) out.set(v, k);
    return out;
}
