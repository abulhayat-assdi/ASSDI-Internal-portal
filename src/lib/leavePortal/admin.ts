import 'server-only';
import type { NextRequest } from 'next/server';
import { getSessionUser, hasRequiredPermission, isAdmin, type JWTPayload } from '@/lib/auth';
import { withCourseContext } from '@/lib/db';
import { getCourseById } from '@/lib/course';
import { isFeatureEnabled } from '@/lib/features';
import { logActivity } from '@/lib/activityLog';
import { LEAVE_PORTAL_FEATURE } from './accounts';
import { invalidate } from './cache';
import { inList, select } from './client';
import { isConfigured, leavePortalUrl } from './config';

/** Admin (course) or the `admin_leave` permission, tied to a course. */
export async function leavePortalAdmin(req: NextRequest): Promise<{ user: JWTPayload; courseId: string } | null> {
    const user = await getSessionUser(req);
    if (!user?.courseId) return null;
    if (!(isAdmin(user) || hasRequiredPermission(user, 'admin_leave'))) return null;
    return { user, courseId: user.courseId };
}

export async function audit(courseId: string, user: JWTPayload, actionType: string, targetId: string, description: string) {
    await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        logActivity(tx, {
            courseId,
            actorUid: user.id,
            actorRole: user.role === 'teacher' ? 'TEACHER' : 'ADMIN',
            actionType,
            targetType: 'leave_portal',
            targetId,
            description,
        }),
    ).catch(() => undefined);
}

export interface LpCourse {
    id: number;
    name: string;
}
export interface LpBatch {
    id: number;
    course_id: number;
    number: number;
    name: string;
    is_active: boolean;
}

export async function listLpCourses(): Promise<LpCourse[]> {
    return select<LpCourse>('courses', [['select', 'id,name'], ['order', 'id.asc']]);
}

export async function listLpBatches(lpCourseId: number): Promise<LpBatch[]> {
    return select<LpBatch>('batches', [
        ['select', 'id,course_id,number,name,is_active'],
        ['course_id', `eq.${lpCourseId}`],
        ['order', 'number.asc'],
    ]);
}

export async function lpBatchesByIds(ids: number[]): Promise<LpBatch[]> {
    if (ids.length === 0) return [];
    return select<LpBatch>('batches', [['select', 'id,course_id,number,name,is_active'], ['id', inList(ids)]]);
}

export interface StatusAccountProblem {
    accountId: string;
    kind: string;
    name: string;
    detail: string;
    mobile: string;
    status: string;
    lastError: string;
    updatedAt: Date;
}

/** Everything the setup page shows. No call to the leave portal. */
export async function leavePortalStatus(courseId: string) {
    const course = await getCourseById(courseId);
    const data = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const [courseMap, batches, maps, accounts] = await Promise.all([
            tx.leavePortalCourseMap.findFirst({ where: { courseId } }),
            tx.batch.findMany({ where: { courseId }, select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
            tx.leavePortalBatchMap.findMany({ where: { courseId } }),
            tx.leavePortalAccount.findMany({ where: { courseId }, orderBy: { updatedAt: 'desc' } }),
        ]);
        const studentIds = accounts.map((a) => a.batchStudentId).filter((x): x is string => Boolean(x));
        const userIds = accounts.map((a) => a.userId).filter((x): x is string => Boolean(x));
        const [students, users, rosterCounts] = await Promise.all([
            studentIds.length
                ? tx.batchStudent.findMany({ where: { courseId, id: { in: studentIds } }, select: { id: true, name: true, roll: true, batchName: true, batchId: true } })
                : Promise.resolve([]),
            userIds.length ? tx.user.findMany({ where: { courseId, id: { in: userIds } }, select: { id: true, displayName: true, role: true } }) : Promise.resolve([]),
            tx.batchStudent.groupBy({ by: ['batchId'], where: { courseId }, _count: { _all: true } }),
        ]);
        return { courseMap, batches, maps, accounts, students, users, rosterCounts };
    });

    const studentById = new Map(data.students.map((s) => [s.id, s]));
    const userById = new Map(data.users.map((u) => [u.id, u]));
    const mapByBatch = new Map(data.maps.map((m) => [m.batchId, m]));
    const rosterByBatch = new Map(data.rosterCounts.map((r) => [r.batchId, r._count._all]));

    const counts = { LINKED: 0, CREATED: 0, ERROR: 0, WARNING: 0 } as Record<string, number>;
    const perBatch = new Map<string, Record<string, number>>();
    const problems: StatusAccountProblem[] = [];
    for (const a of data.accounts) {
        counts[a.status] = (counts[a.status] ?? 0) + 1;
        if (a.status !== 'ERROR' && a.lastError) counts.WARNING += 1;
        const st = a.batchStudentId ? studentById.get(a.batchStudentId) : undefined;
        if (st) {
            const b = perBatch.get(st.batchId) ?? { LINKED: 0, CREATED: 0, ERROR: 0, WARNING: 0 };
            b[a.status] = (b[a.status] ?? 0) + 1;
            if (a.status !== 'ERROR' && a.lastError) b.WARNING += 1;
            perBatch.set(st.batchId, b);
        }
        if (a.status === 'ERROR' || a.lastError) {
            const u = a.userId ? userById.get(a.userId) : undefined;
            problems.push({
                accountId: a.id,
                kind: a.kind,
                name: st?.name ?? u?.displayName ?? '(removed)',
                detail: st ? `${st.batchName} · Roll ${st.roll}` : u ? u.role : '',
                mobile: a.mobile,
                status: a.status,
                lastError: a.lastError,
                updatedAt: a.updatedAt,
            });
        }
    }

    return {
        configured: isConfigured(),
        featureEnabled: Boolean(course && isFeatureEnabled(course.settings, LEAVE_PORTAL_FEATURE)),
        portalUrl: leavePortalUrl(),
        courseMap: data.courseMap ? { lpCourseId: data.courseMap.lpCourseId, lpCourseName: data.courseMap.lpCourseName } : null,
        batches: data.batches.map((b) => {
            const m = mapByBatch.get(b.id);
            return {
                batchId: b.id,
                name: b.name,
                status: b.status,
                students: rosterByBatch.get(b.id) ?? 0,
                map: m ? { lpCourseId: m.lpCourseId, lpBatchId: m.lpBatchId, lpBatchNumber: m.lpBatchNumber, enabled: m.enabled } : null,
                accounts: perBatch.get(b.id) ?? { LINKED: 0, CREATED: 0, ERROR: 0, WARNING: 0 },
            };
        }),
        counts,
        problems: problems.slice(0, 500),
    };
}

/** Save the course map; batch maps of another leave-portal course are switched off. */
export async function saveCourseMap(courseId: string, lpCourseId: number) {
    const courses = await listLpCourses();
    const lp = courses.find((c) => c.id === lpCourseId);
    if (!lp) throw new Error('That leave-portal course does not exist.');
    const disabled = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        await tx.leavePortalCourseMap.upsert({
            where: { courseId },
            create: { courseId, lpCourseId, lpCourseName: lp.name },
            update: { lpCourseId, lpCourseName: lp.name },
        });
        const r = await tx.leavePortalBatchMap.updateMany({ where: { courseId, lpCourseId: { not: lpCourseId }, enabled: true }, data: { enabled: false } });
        return r.count;
    });
    invalidate(`presence:${courseId}:`);
    return { lpCourseId, lpCourseName: lp.name, disabledBatchMaps: disabled };
}

export interface BatchMapInput {
    batchId: string;
    /** null = remove the map */
    lpBatchId: number | null;
    enabled?: boolean;
}

export async function saveBatchMaps(courseId: string, input: BatchMapInput[]) {
    const courseMap = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) => tx.leavePortalCourseMap.findFirst({ where: { courseId } }));
    if (!courseMap) throw new Error('Map the course to a leave-portal course first.');
    const ids = [...new Set(input.map((i) => i.lpBatchId).filter((x): x is number => x != null))];
    const lpBatches = new Map((await lpBatchesByIds(ids)).map((b) => [b.id, b]));
    const seen = new Set<number>();
    for (const i of input) {
        if (i.lpBatchId == null) continue;
        const b = lpBatches.get(i.lpBatchId);
        if (!b) throw new Error(`Leave-portal batch ${i.lpBatchId} does not exist.`);
        if (b.course_id !== courseMap.lpCourseId) throw new Error(`Leave-portal ${b.name} belongs to another course.`);
        if (seen.has(b.id)) throw new Error(`Leave-portal ${b.name} is mapped to two batches.`);
        seen.add(b.id);
    }
    await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const ours = new Set((await tx.batch.findMany({ where: { courseId, id: { in: input.map((i) => i.batchId) } }, select: { id: true } })).map((b) => b.id));
        for (const i of input) {
            if (!ours.has(i.batchId)) throw new Error('Unknown batch.');
            if (i.lpBatchId == null) {
                await tx.leavePortalBatchMap.deleteMany({ where: { courseId, batchId: i.batchId } });
                continue;
            }
            const b = lpBatches.get(i.lpBatchId)!;
            await tx.leavePortalBatchMap.upsert({
                where: { batchId: i.batchId },
                create: { courseId, batchId: i.batchId, lpCourseId: b.course_id, lpBatchId: b.id, lpBatchNumber: b.number, enabled: i.enabled ?? true },
                update: { lpCourseId: b.course_id, lpBatchId: b.id, lpBatchNumber: b.number, enabled: i.enabled ?? true },
            });
        }
    });
    invalidate(`presence:${courseId}:`);
}
