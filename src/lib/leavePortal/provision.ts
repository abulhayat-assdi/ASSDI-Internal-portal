import 'server-only';
import { randomBytes } from 'node:crypto';
import { withCourseContext } from '@/lib/db';
import { isBlockingStatus } from '@/lib/studentAccess';
import { invalidate } from './cache';
import { LeavePortalError, adminCreateUser, inList, rpc, select, update } from './client';
import { loginEmailFor } from './config';
import { decideExistingProfile, normalizeBdMobile, type LpProfileRow, type LpRole } from './compute';
import type { AccountStatus } from './accounts';

/**
 * Creates or links leave-portal accounts for our people and records the
 * outcome in leave_portal_accounts (LINKED | CREATED | ERROR + lastError).
 * A LINKED/CREATED row with a non-empty lastError is a WARNING (usable).
 *
 * Accounts are made exactly like the leave portal's own admin-users Edge
 * Function does (supabase/functions/admin-users/index.ts:137-147): GoTrue admin
 * createUser with email <mobile>@leave.assunnahfoundation.org, email_confirm,
 * user_metadata {full_name, mobile, course_id, batch_id, course_ids, roll_number,
 * designation} and app_metadata {provisioned:true, role}; its trigger
 * handle_new_user (0015_registration_approval_roles.sql:111) makes the profile
 * (status active) and staff_courses rows. The password is random and never shown.
 */

const PROFILE_COLUMNS = 'id,role,status,full_name,mobile,course_id,batch_id,roll_number,removed_at,is_super_admin';

export interface ProvisionResult {
    accountId: string | null;
    status: AccountStatus;
    lpUserId: string | null;
    /** warning (usable) or error text */
    message: string;
}

interface LpBatchRow {
    id: number;
    course_id: number;
    number: number;
    name: string;
    is_active: boolean;
}

function errText(err: unknown): string {
    if (err instanceof LeavePortalError) return err.message;
    if (err instanceof Error) return err.message.slice(0, 300);
    return 'Unknown error';
}

function randomPassword(): string {
    return `${randomBytes(24).toString('base64url')}Aa1!`;
}

/** Leave-portal profile names may not contain "?" (trg_profile_name_ok, 0023_phaseA_gate_status.sql:136). */
function cleanName(name: string): string {
    return name.replace(/[?�]/g, '').replace(/\s+/g, ' ').trim();
}

async function profileByMobile(mobile: string): Promise<LpProfileRow | null> {
    const rows = await select<LpProfileRow>('profiles', [['select', PROFILE_COLUMNS], ['mobile', `eq.${mobile}`], ['limit', '1']]);
    return rows[0] ?? null;
}

/** Another student row (any course) already linked to this leave-portal account? Returns a short label. */
async function linkedElsewhere(lpUserId: string, courseId: string, batchStudentId: string): Promise<string | null> {
    return withCourseContext({ courseId: null, isSuperAdmin: true }, async (tx) => {
        const other = await tx.leavePortalAccount.findFirst({
            where: { lpUserId, kind: 'student', NOT: { courseId, batchStudentId } },
            select: { courseId: true, batchStudentId: true },
        });
        if (!other) return null;
        if (other.courseId !== courseId || !other.batchStudentId) return 'in another course';
        const st = await tx.batchStudent.findFirst({ where: { id: other.batchStudentId }, select: { roll: true, batchName: true } });
        return st ? `${st.batchName}, roll ${st.roll}` : 'in this course';
    });
}

async function profileById(id: string): Promise<LpProfileRow | null> {
    const rows = await select<LpProfileRow>('profiles', [['select', PROFILE_COLUMNS], ['id', `eq.${id}`], ['limit', '1']]);
    return rows[0] ?? null;
}

async function lpBatches(ids: number[]): Promise<Map<number, LpBatchRow>> {
    const list = [...new Set(ids.filter((n) => Number.isFinite(n)))];
    if (list.length === 0) return new Map();
    const rows = await select<LpBatchRow>('batches', [['select', 'id,course_id,number,name,is_active'], ['id', inList(list)]]);
    return new Map(rows.map((b) => [b.id, b]));
}

async function rollTaken(lpBatchId: number, roll: string, exceptId?: string): Promise<boolean> {
    const rows = await select<{ id: string }>('profiles', [
        ['select', 'id'],
        ['role', 'eq.student'],
        ['batch_id', `eq.${lpBatchId}`],
        ['roll_number', `eq.${roll}`],
        ['removed_at', 'is.null'],
    ]);
    return rows.some((r) => r.id !== exceptId);
}

async function staffCourses(userId: string): Promise<number[]> {
    const rows = await select<{ course_id: number }>('staff_courses', [['select', 'course_id'], ['user_id', `eq.${userId}`]]);
    return rows.map((r) => r.course_id);
}

async function createLpUser(input: {
    role: LpRole;
    mobile: string;
    fullName: string;
    courseId: number;
    batchId?: number;
    roll?: string;
    designation?: string;
}): Promise<string> {
    // A login without a profile blocks the mobile — the leave portal's own create path removes it first.
    await rpc('cleanup_orphan_login', { p_mobile: input.mobile }).catch(() => undefined);
    const user = await adminCreateUser({
        email: loginEmailFor(input.mobile),
        password: randomPassword(),
        email_confirm: true,
        user_metadata: {
            full_name: input.fullName,
            mobile: input.mobile,
            course_id: input.courseId,
            batch_id: input.role === 'student' ? input.batchId ?? null : null,
            course_ids: input.role === 'student' ? null : [input.courseId],
            roll_number: input.role === 'student' ? input.roll ?? null : null,
            designation: input.designation || null,
        },
        app_metadata: { provisioned: true, role: input.role, source: 'asm-portal' },
    });
    const profile = await profileById(user.id);
    if (!profile) throw new LeavePortalError('bad_response', 'Login was created but the leave portal made no profile for it (check handle_new_user).');
    return user.id;
}

// ── persistence ──────────────────────────────────────────────────────────────

type AccountKey = { batchStudentId: string } | { userId: string };

async function saveAccount(
    courseId: string,
    kind: LpRole,
    key: AccountKey,
    data: { mobile: string; lpUserId: string | null; status: AccountStatus; lastError: string },
): Promise<string> {
    const now = new Date();
    const linkedAt = data.status === 'ERROR' ? undefined : now;
    const row = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) => {
        const create = { courseId, kind, mobile: data.mobile, lpUserId: data.lpUserId, status: data.status, lastError: data.lastError, linkedAt: linkedAt ?? null, ...key };
        const updateData = {
            kind,
            mobile: data.mobile,
            status: data.status,
            lastError: data.lastError,
            // keep a previous link when this attempt failed
            ...(data.lpUserId ? { lpUserId: data.lpUserId } : {}),
            ...(linkedAt ? { linkedAt } : {}),
        };
        return 'batchStudentId' in key
            ? tx.leavePortalAccount.upsert({
                  where: { courseId_batchStudentId: { courseId, batchStudentId: key.batchStudentId } },
                  create,
                  update: updateData,
                  select: { id: true },
              })
            : tx.leavePortalAccount.upsert({
                  where: { courseId_userId: { courseId, userId: key.userId } },
                  create,
                  update: updateData,
                  select: { id: true },
              });
    });
    invalidate(`presence:${courseId}:`);
    return row.id;
}

async function fail(courseId: string, kind: LpRole, key: AccountKey, mobile: string, message: string): Promise<ProvisionResult> {
    const accountId = await saveAccount(courseId, kind, key, { mobile, lpUserId: null, status: 'ERROR', lastError: message });
    return { accountId, status: 'ERROR', lpUserId: null, message };
}

// ── students ─────────────────────────────────────────────────────────────────

export interface EnsureOptions {
    /** Re-check even when a usable link is already stored (sync / retry). */
    force?: boolean;
}

/** Make sure the roster student (batch_students.id) has a leave-portal account. */
export async function ensureStudentAccount(courseId: string, batchStudentId: string, opts: EnsureOptions = {}): Promise<ProvisionResult> {
    const key = { batchStudentId };
    const local = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const student = await tx.batchStudent.findFirst({
            where: { id: batchStudentId, courseId },
            select: { id: true, batchId: true, name: true, roll: true, phone: true },
        });
        const map = student ? await tx.leavePortalBatchMap.findFirst({ where: { courseId, batchId: student.batchId } }) : null;
        const existing = await tx.leavePortalAccount.findFirst({ where: { courseId, batchStudentId } });
        return { student, map, existing };
    });
    if (!local.student) return { accountId: local.existing?.id ?? null, status: 'ERROR', lpUserId: null, message: 'Student not found.' };
    const mobile = normalizeBdMobile(local.student.phone);
    const rawMobile = (local.student.phone || '').trim();

    if (!local.map || !local.map.enabled) return fail(courseId, 'student', key, mobile ?? rawMobile, "The student's batch is not mapped to a leave-portal batch (or the map is off).");
    if (!mobile) return fail(courseId, 'student', key, rawMobile, `Mobile "${rawMobile || '(empty)'}" is not a valid Bangladesh mobile (01XXXXXXXXX).`);

    const ex = local.existing;
    if (!opts.force && ex && ex.lpUserId && ex.status !== 'ERROR' && ex.mobile === mobile) {
        return { accountId: ex.id, status: ex.status as AccountStatus, lpUserId: ex.lpUserId, message: ex.lastError };
    }

    try {
        const name = cleanName(local.student.name) || `Roll ${local.student.roll}`;
        const roll = local.student.roll.trim();
        const found = await profileByMobile(mobile);
        if (found) {
            const batches = await lpBatches([found.batch_id ?? NaN, local.map.lpBatchId]);
            const target = batches.get(local.map.lpBatchId);
            const decision = decideExistingProfile(found, {
                kind: 'student',
                name,
                roll,
                lpCourseId: local.map.lpCourseId,
                lpBatchId: local.map.lpBatchId,
                currentBatchActive: found.batch_id != null ? batches.get(found.batch_id)?.is_active ?? true : true,
                targetBatchActive: Boolean(target?.is_active),
                rollTakenInTarget: target ? await rollTaken(local.map.lpBatchId, roll, found.id) : true,
            });
            if (decision.action === 'refuse') return fail(courseId, 'student', key, mobile, decision.error);
            const holder = await linkedElsewhere(found.id, courseId, batchStudentId);
            if (holder) return fail(courseId, 'student', key, mobile, `That leave-portal account is already linked to another student (${holder}). Two students cannot share one account — give this student their own mobile.`);
            if (decision.action === 'move') {
                await update('profiles', [['id', `eq.${found.id}`], ['role', 'eq.student']], {
                    course_id: local.map.lpCourseId,
                    batch_id: local.map.lpBatchId,
                    roll_number: roll,
                });
            }
            const message = decision.warnings.join(' ');
            const accountId = await saveAccount(courseId, 'student', key, { mobile, lpUserId: found.id, status: 'LINKED', lastError: message });
            return { accountId, status: 'LINKED', lpUserId: found.id, message };
        }

        const target = (await lpBatches([local.map.lpBatchId])).get(local.map.lpBatchId);
        if (!target) return fail(courseId, 'student', key, mobile, `Leave-portal batch ${local.map.lpBatchId} no longer exists — re-map the batch.`);
        if (!target.is_active) return fail(courseId, 'student', key, mobile, `Leave-portal ${target.name} is not active (Expired) — activate it in the leave portal, then retry.`);
        if (await rollTaken(target.id, roll)) return fail(courseId, 'student', key, mobile, `Roll ${roll} is already used by another student in leave-portal ${target.name}.`);

        const lpUserId = await createLpUser({ role: 'student', mobile, fullName: name, courseId: target.course_id, batchId: target.id, roll });
        const accountId = await saveAccount(courseId, 'student', key, { mobile, lpUserId, status: 'CREATED', lastError: '' });
        return { accountId, status: 'CREATED', lpUserId, message: '' };
    } catch (err) {
        return fail(courseId, 'student', key, mobile, errText(err));
    }
}

// ── staff ────────────────────────────────────────────────────────────────────

/** Our teacher → leave-portal Teacher; our course admin → Incharge, of the mapped course. */
export async function ensureStaffAccount(courseId: string, userId: string, kind: 'teacher' | 'incharge', opts: EnsureOptions = {}): Promise<ProvisionResult> {
    const key = { userId };
    const local = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const user = await tx.user.findFirst({
            where: { id: userId, courseId, deletedAt: null },
            select: { id: true, displayName: true, email: true, teacherId: true },
        });
        let teacher = null as null | { name: string; phone: string; designation: string };
        if (user) {
            teacher =
                (user.teacherId
                    ? await tx.teacher.findFirst({ where: { courseId, teacherId: user.teacherId }, select: { name: true, phone: true, designation: true } })
                    : null) ??
                (await tx.teacher.findFirst({
                    where: { courseId, OR: [{ loginEmail: user.email }, { email: user.email }] },
                    select: { name: true, phone: true, designation: true },
                }));
        }
        const map = await tx.leavePortalCourseMap.findFirst({ where: { courseId } });
        const existing = await tx.leavePortalAccount.findFirst({ where: { courseId, userId } });
        return { user, teacher, map, existing };
    });
    if (!local.user) return { accountId: local.existing?.id ?? null, status: 'ERROR', lpUserId: null, message: 'User not found.' };
    const rawMobile = (local.teacher?.phone || '').trim();
    const mobile = normalizeBdMobile(rawMobile);
    if (!local.map) return fail(courseId, kind, key, mobile ?? rawMobile, 'This course is not mapped to a leave-portal course yet.');
    if (!mobile) {
        return fail(courseId, kind, key, rawMobile, local.teacher
            ? `Mobile "${rawMobile || '(empty)'}" on the teacher profile is not a valid Bangladesh mobile.`
            : 'No teacher profile with a mobile number is linked to this login — add one in the Teacher Directory.');
    }

    const ex = local.existing;
    if (!opts.force && ex && ex.lpUserId && ex.status !== 'ERROR' && ex.mobile === mobile && ex.kind === kind) {
        return { accountId: ex.id, status: ex.status as AccountStatus, lpUserId: ex.lpUserId, message: ex.lastError };
    }

    try {
        const name = cleanName(local.teacher?.name || local.user.displayName) || mobile;
        const found = await profileByMobile(mobile);
        if (found) {
            const decision = decideExistingProfile(found, {
                kind,
                name,
                lpCourseId: local.map.lpCourseId,
                staffCourseIds: await staffCourses(found.id).catch(() => undefined),
            });
            if (decision.action === 'refuse') return fail(courseId, kind, key, mobile, decision.error);
            const message = decision.warnings.join(' ');
            const accountId = await saveAccount(courseId, kind, key, { mobile, lpUserId: found.id, status: 'LINKED', lastError: message });
            return { accountId, status: 'LINKED', lpUserId: found.id, message };
        }
        const lpUserId = await createLpUser({ role: kind, mobile, fullName: name, courseId: local.map.lpCourseId, designation: local.teacher?.designation || undefined });
        const accountId = await saveAccount(courseId, kind, key, { mobile, lpUserId, status: 'CREATED', lastError: '' });
        return { accountId, status: 'CREATED', lpUserId, message: '' };
    } catch (err) {
        return fail(courseId, kind, key, mobile, errText(err));
    }
}

// ── batch sync ───────────────────────────────────────────────────────────────

export type SyncAction = 'ok' | 'link' | 'link_warning' | 'move' | 'create' | 'error';

export interface SyncRow {
    batchStudentId: string;
    roll: string;
    name: string;
    mobile: string;
    /** what will happen (preview) or what happened (apply) */
    action: SyncAction;
    detail: string;
    status?: AccountStatus;
}

export interface SyncResult {
    batchId: string;
    applied: boolean;
    lpBatch: { id: number; name: string; isActive: boolean } | null;
    counts: Record<SyncAction, number>;
    rows: SyncRow[];
}

function countRows(rows: SyncRow[]): Record<SyncAction, number> {
    const c: Record<SyncAction, number> = { ok: 0, link: 0, link_warning: 0, move: 0, create: 0, error: 0 };
    for (const r of rows) c[r.action]++;
    return c;
}

/** Runs `fn` over items with at most `limit` running at once (gentle on the free plan). */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    async function worker() {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]);
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
}

/**
 * Preview (apply=false): what syncing the batch would do, without writing
 * anything anywhere. Apply: ensure every roster student of the batch has an
 * account (students whose course status blocks portal access are skipped).
 */
export async function syncBatch(courseId: string, batchId: string, apply: boolean): Promise<SyncResult> {
    const { students, map, accounts } = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
        const students = (
            await tx.batchStudent.findMany({
                where: { courseId, batchId },
                select: { id: true, name: true, roll: true, phone: true, courseStatus: true },
            })
        ).filter((s) => !isBlockingStatus(s.courseStatus));
        const map = await tx.leavePortalBatchMap.findFirst({ where: { courseId, batchId } });
        const accounts = await tx.leavePortalAccount.findMany({
            where: { courseId, kind: 'student', batchStudentId: { in: students.map((s) => s.id) } },
        });
        return { students, map, accounts };
    });
    students.sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
    const byStudent = new Map(accounts.filter((a) => a.batchStudentId).map((a) => [a.batchStudentId as string, a]));

    if (!map || !map.enabled) {
        const rows = students.map<SyncRow>((s) => ({ batchStudentId: s.id, roll: s.roll, name: s.name, mobile: s.phone, action: 'error', detail: 'Batch is not mapped (or the map is off).' }));
        return { batchId, applied: false, lpBatch: null, counts: countRows(rows), rows };
    }

    if (apply) {
        const results = await pool(students, 4, (s) => ensureStudentAccount(courseId, s.id, { force: true }));
        const rows = students.map<SyncRow>((s, i) => {
            const r = results[i];
            const action: SyncAction = r.status === 'ERROR' ? 'error' : r.status === 'CREATED' ? 'create' : r.message ? 'link_warning' : 'link';
            return { batchStudentId: s.id, roll: s.roll, name: s.name, mobile: normalizeBdMobile(s.phone) ?? s.phone, action, detail: r.message, status: r.status };
        });
        const lp = (await lpBatches([map.lpBatchId]).catch(() => new Map<number, LpBatchRow>())).get(map.lpBatchId);
        return { batchId, applied: true, lpBatch: lp ? { id: lp.id, name: lp.name, isActive: lp.is_active } : null, counts: countRows(rows), rows };
    }

    // ---- preview: read-only ----
    const batches = await lpBatches([map.lpBatchId]);
    const target = batches.get(map.lpBatchId) ?? null;
    const mobiles = students.map((s) => normalizeBdMobile(s.phone)).filter((m): m is string => Boolean(m));
    const profiles = new Map<string, LpProfileRow>();
    for (let i = 0; i < mobiles.length; i += 80) {
        const part = [...new Set(mobiles.slice(i, i + 80))];
        for (const p of await select<LpProfileRow>('profiles', [['select', PROFILE_COLUMNS], ['mobile', inList(part)]])) profiles.set(p.mobile, p);
    }
    const otherBatchIds = [...profiles.values()].map((p) => p.batch_id).filter((b): b is number => b != null && b !== map.lpBatchId);
    for (const [id, b] of await lpBatches(otherBatchIds)) batches.set(id, b);
    const rollsInTarget = new Map<string, string>();
    if (target) {
        for (const p of await select<{ id: string; roll_number: string | null }>('profiles', [
            ['select', 'id,roll_number'],
            ['role', 'eq.student'],
            ['batch_id', `eq.${target.id}`],
            ['removed_at', 'is.null'],
        ])) if (p.roll_number) rollsInTarget.set(p.roll_number.trim(), p.id);
    }

    const rows = students.map<SyncRow>((s) => {
        const mobile = normalizeBdMobile(s.phone);
        const base = { batchStudentId: s.id, roll: s.roll, name: s.name, mobile: mobile ?? s.phone };
        if (!mobile) return { ...base, action: 'error', detail: `Mobile "${s.phone || '(empty)'}" is not a valid Bangladesh mobile.` };
        const acc = byStudent.get(s.id);
        const found = profiles.get(mobile);
        if (acc && acc.lpUserId && acc.status !== 'ERROR' && acc.mobile === mobile && found?.id === acc.lpUserId) {
            return { ...base, action: 'ok', detail: acc.lastError, status: acc.status as AccountStatus };
        }
        const roll = s.roll.trim();
        if (found) {
            const takenBy = rollsInTarget.get(roll);
            const d = decideExistingProfile(found, {
                kind: 'student',
                name: cleanName(s.name),
                roll,
                lpCourseId: map.lpCourseId,
                lpBatchId: map.lpBatchId,
                currentBatchActive: found.batch_id != null ? batches.get(found.batch_id)?.is_active ?? true : true,
                targetBatchActive: Boolean(target?.is_active),
                rollTakenInTarget: !target || (takenBy !== undefined && takenBy !== found.id),
            });
            if (d.action === 'refuse') return { ...base, action: 'error', detail: d.error };
            if (d.action === 'move') return { ...base, action: 'move', detail: d.warnings.join(' ') };
            return { ...base, action: d.warnings.length ? 'link_warning' : 'link', detail: d.warnings.join(' ') };
        }
        if (!target) return { ...base, action: 'error', detail: `Leave-portal batch ${map.lpBatchId} not found.` };
        if (!target.is_active) return { ...base, action: 'error', detail: `Leave-portal ${target.name} is not active (Expired).` };
        if (rollsInTarget.has(roll)) return { ...base, action: 'error', detail: `Roll ${roll} is already used in leave-portal ${target.name}.` };
        return { ...base, action: 'create', detail: '' };
    });
    return { batchId, applied: false, lpBatch: target ? { id: target.id, name: target.name, isActive: target.is_active } : null, counts: countRows(rows), rows };
}

/** Retry one stored account (from the problem list). */
export async function retryAccount(courseId: string, accountId: string): Promise<ProvisionResult> {
    const acc = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) => tx.leavePortalAccount.findFirst({ where: { id: accountId, courseId } }));
    if (!acc) return { accountId, status: 'ERROR', lpUserId: null, message: 'Account row not found.' };
    if (acc.kind === 'student' && acc.batchStudentId) return ensureStudentAccount(courseId, acc.batchStudentId, { force: true });
    if ((acc.kind === 'teacher' || acc.kind === 'incharge') && acc.userId) return ensureStaffAccount(courseId, acc.userId, acc.kind, { force: true });
    return { accountId, status: 'ERROR', lpUserId: null, message: 'Account row has no person attached.' };
}
