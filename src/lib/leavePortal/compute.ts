/**
 * Pure computations over raw leave-portal rows (no I/O) — tested in compute.test.ts.
 *
 * Leave-portal facts these rely on (Gate-Access-Portal supabase/migrations):
 *  - scan_logs(student_id, leave_id, action 'ENTRY'|'EXIT', scanned_at) — 0001_schema.sql.
 *    ENTRY/EXIT alternates per student; an ENTRY carries the leave_id of the EXIT
 *    it closes (process_scan, 0001_schema.sql "ENTRY: use the leave of the last EXIT").
 *  - leave_requests.start_at / end_at are generated timestamptz columns (Dhaka
 *    wall time → instant) — 0006_multiday_buffer_courses.sql:21-23.
 *  - leave_requests.official (bulk / field work) — 0044_bulk_approve_bulk_leave_audit.sql:111.
 * Bangladesh has no DST, so a Dhaka day is a fixed UTC+6 window.
 */

export type ScanAction = 'ENTRY' | 'EXIT';

export interface LpScanRow {
    id: number | string;
    student_id: string;
    leave_id: string | null;
    action: ScanAction | string;
    scanned_at: string;
}

export interface LpLeaveRow {
    id: string;
    student_id: string;
    status: string;
    official?: boolean | null;
    reason?: string | null;
    start_at: string;
    end_at: string;
}

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" Dhaka day of an instant. */
export function dhakaDay(d: Date): string {
    return new Date(d.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Start instant of a Dhaka day. */
export function dhakaDayStart(day: string): Date {
    return new Date(`${day}T00:00:00+06:00`);
}

/** Exclusive end instant of a Dhaka day (start of the next day). */
export function dhakaDayEnd(day: string): Date {
    return new Date(dhakaDayStart(day).getTime() + DAY_MS);
}

/** Every Dhaka day touched by [start, end) — end on a midnight does not add that day. */
export function dhakaDaysBetween(start: Date, end: Date): string[] {
    const days: string[] = [];
    if (!(end.getTime() > start.getTime())) {
        days.push(dhakaDay(start));
        return days;
    }
    let day = dhakaDay(start);
    const lastInstant = new Date(end.getTime() - 1);
    const last = dhakaDay(lastInstant);
    for (let guard = 0; guard < 400; guard++) {
        days.push(day);
        if (day >= last) break;
        day = dhakaDay(dhakaDayEnd(day));
    }
    return days;
}

const ts = (s: string) => new Date(s).getTime();

function byTime(a: LpScanRow, b: LpScanRow): number {
    return ts(a.scanned_at) - ts(b.scanned_at) || Number(a.id) - Number(b.id);
}

export interface ScanPair {
    studentId: string;
    leaveId: string | null;
    exitAt: Date;
    /** null = still outside */
    entryAt: Date | null;
}

/**
 * EXIT → next ENTRY pairs, per student, in time order. A second EXIT without
 * an ENTRY between them (should not happen — the server alternates) closes
 * nothing: the earlier exit is kept open-ended only if it is the last one,
 * otherwise it ends where the next EXIT starts.
 */
export function pairScans(scans: LpScanRow[]): ScanPair[] {
    const byStudent = new Map<string, LpScanRow[]>();
    for (const s of scans) {
        const list = byStudent.get(s.student_id) ?? [];
        list.push(s);
        byStudent.set(s.student_id, list);
    }
    const out: ScanPair[] = [];
    for (const [studentId, list] of byStudent) {
        list.sort(byTime);
        let open: LpScanRow | null = null;
        for (const s of list) {
            if (s.action === 'EXIT') {
                if (open) out.push({ studentId, leaveId: open.leave_id, exitAt: new Date(open.scanned_at), entryAt: new Date(s.scanned_at) });
                open = s;
            } else if (s.action === 'ENTRY' && open) {
                out.push({ studentId, leaveId: open.leave_id, exitAt: new Date(open.scanned_at), entryAt: new Date(s.scanned_at) });
                open = null;
            }
        }
        if (open) out.push({ studentId, leaveId: open.leave_id, exitAt: new Date(open.scanned_at), entryAt: null });
    }
    return out.sort((a, b) => a.exitAt.getTime() - b.exitAt.getTime());
}

/** EXCUSED = out on personal leave, FIELD = out on official leave, LATE = still out after the leave ended. */
export type Presence = 'EXCUSED' | 'FIELD' | 'LATE';

/** Leave statuses that count as granted for presence (single-entry leaves become `completed` on return; a past leave may be `expired`). An EXIT is still required. */
export const GRANTED_STATUSES = ['approved', 'completed', 'expired'];

/**
 * Who is away at `at`, keyed by leave-portal student id:
 *  - the student has a granted leave whose window [start_at, end_at] covers `at`
 *    (whether or not the gate has scanned them out yet — the dashboard's
 *    "On Leave Today" shows the same students), UNLESS
 *  - they already came back from it: their last scan at or before `at` is an
 *    ENTRY on one of the covering leaves (or an unlinked ENTRY after the leave began).
 * Official leave → FIELD, otherwise EXCUSED (the EXIT's own leave decides; the
 * covering leave is the fallback).
 *
 * Still outside after the leave they went out on has ended → LATE.
 * The teacher can override every pre-fill.
 */
export function computePresence(leaves: LpLeaveRow[], scans: LpScanRow[], at: Date): Map<string, Presence> {
    const t = at.getTime();
    const covering = new Map<string, LpLeaveRow[]>();
    const leaveById = new Map<string, LpLeaveRow>();
    for (const l of leaves) {
        leaveById.set(l.id, l);
        if (!GRANTED_STATUSES.includes(l.status)) continue;
        if (ts(l.start_at) <= t && t <= ts(l.end_at)) {
            const list = covering.get(l.student_id) ?? [];
            list.push(l);
            covering.set(l.student_id, list);
        }
    }
    const last = new Map<string, LpScanRow>();
    for (const s of scans) {
        if (ts(s.scanned_at) > t) continue;
        const prev = last.get(s.student_id);
        if (!prev || byTime(prev, s) < 0) last.set(s.student_id, s);
    }
    const out = new Map<string, Presence>();
    for (const [studentId, list] of covering) {
        const s = last.get(studentId);
        if (s && s.action === 'ENTRY') {
            const firstStart = Math.min(...list.map((l) => ts(l.start_at)));
            const back = s.leave_id ? list.some((l) => l.id === s.leave_id) : ts(s.scanned_at) >= firstStart;
            if (back) continue;
        }
        const exitLeave = s && s.action === 'EXIT' && s.leave_id ? leaveById.get(s.leave_id) : undefined;
        const leave = exitLeave ?? list[0];
        out.set(studentId, leave.official ? 'FIELD' : 'EXCUSED');
    }
    // Still outside after the leave they went out on has ended (did not come back in time) → LATE.
    for (const [studentId, s] of last) {
        if (out.has(studentId) || s.action !== 'EXIT' || !s.leave_id) continue;
        const leave = leaveById.get(s.leave_id);
        if (leave && GRANTED_STATUSES.includes(leave.status) && ts(leave.end_at) < t) out.set(studentId, 'LATE');
    }
    return out;
}

/**
 * Dhaka days each student was actually outside on a personal (non-official)
 * leave: EXIT → ENTRY (or → now), clipped to the leave's end_at so a late
 * return does not excuse the extra days. Only days within [from, to].
 */
export function computeLeaveDays(leaves: LpLeaveRow[], scans: LpScanRow[], from: string, to: string, now: Date = new Date()): Map<string, Set<string>> {
    const leaveById = new Map(leaves.map((l) => [l.id, l]));
    const out = new Map<string, Set<string>>();
    for (const p of pairScans(scans)) {
        const leave = p.leaveId ? leaveById.get(p.leaveId) : undefined;
        if (!leave || leave.official) continue;
        const back = p.entryAt ?? now;
        const endAt = new Date(ts(leave.end_at));
        const until = new Date(Math.max(p.exitAt.getTime(), Math.min(back.getTime(), endAt.getTime())));
        for (const day of dhakaDaysBetween(p.exitAt, until)) {
            if (day < from || day > to) continue;
            const set = out.get(p.studentId) ?? new Set<string>();
            set.add(day);
            out.set(p.studentId, set);
        }
    }
    return out;
}

export interface RawFieldTrip {
    studentId: string;
    leaveId: string;
    date: string;
    exitAt: Date;
    entryAt: Date | null;
    minutes: number;
    reason: string;
}

/** EXIT → ENTRY trips on official leaves whose exit falls on a Dhaka day in [from, to]. */
export function computeFieldTrips(leaves: LpLeaveRow[], scans: LpScanRow[], from: string, to: string, now: Date = new Date()): RawFieldTrip[] {
    const leaveById = new Map(leaves.map((l) => [l.id, l]));
    const out: RawFieldTrip[] = [];
    for (const p of pairScans(scans)) {
        const leave = p.leaveId ? leaveById.get(p.leaveId) : undefined;
        if (!leave || !leave.official) continue;
        const date = dhakaDay(p.exitAt);
        if (date < from || date > to) continue;
        const end = (p.entryAt ?? now).getTime();
        out.push({
            studentId: p.studentId,
            leaveId: leave.id,
            date,
            exitAt: p.exitAt,
            entryAt: p.entryAt,
            minutes: Math.max(0, Math.floor((end - p.exitAt.getTime()) / 60000)),
            reason: leave.reason ?? '',
        });
    }
    return out;
}

// ── mobile numbers / roles ───────────────────────────────────────────────────

/**
 * Bangladesh mobile → "01XXXXXXXXX", or null. Accepts +880 / 880 / 0088 prefixes,
 * spaces, dashes, and a missing leading 0 ("17XXXXXXXX"). When a field holds
 * several numbers ("017…, 018…") the first valid one wins. Same rule as the
 * leave portal's admin-users function (^01[3-9]\d{8}$).
 */
export function normalizeBdMobile(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const ascii = String(raw).replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6));
    for (const part of ascii.split(/[,;/|]|\s{2,}|\bor\b/i)) {
        let d = part.replace(/\D/g, '');
        if (d.startsWith('0088')) d = d.slice(4);
        else if (d.startsWith('88') && d.length === 13) d = d.slice(2);
        if (d.length === 10 && d.startsWith('1')) d = `0${d}`;
        if (/^01[3-9]\d{8}$/.test(d)) return d;
    }
    return null;
}

export type LpRole = 'student' | 'teacher' | 'incharge';

/** Our portal role → leave-portal role. super_admin and unknown roles get null. */
export function leavePortalRoleFor(user: { role: string; impersonatedBy?: string }): LpRole | null {
    if (user.impersonatedBy) return null; // a super admin "logged in as" someone must not enter their leave-portal account
    if (user.role === 'student') return 'student';
    if (user.role === 'teacher') return 'teacher';
    if (user.role === 'admin') return 'incharge';
    return null;
}

/** Where each role lands in the leave portal after SSO. */
export function roleHome(role: LpRole): '/student' | '/teacher' | '/incharge' {
    return role === 'student' ? '/student' : role === 'teacher' ? '/teacher' : '/incharge';
}

/** Where the leave portal opens after SSO: the role's home, or (staff only) the live gate display. */
export type LaunchTarget = 'home' | 'display';

/** `${portal}/sso?token_hash=…&type=magiclink&next=/role` (or `next=/display` for staff). */
export function buildSsoUrl(portalUrl: string, tokenHash: string, role: LpRole, target: LaunchTarget = 'home'): string {
    const next = target === 'display' && role !== 'student' ? '/display' : roleHome(role);
    const qs = new URLSearchParams({ token_hash: tokenHash, type: 'magiclink', next });
    return `${portalUrl.replace(/\/+$/, '')}/sso?${qs.toString()}`;
}

/**
 * Quick open: `${portal}/sso?uid=…&next=…&retry=…`. The leave portal goes straight to `next` when the
 * browser is already logged in as that user, and otherwise to `retry` (our launcher with fresh=1),
 * which comes back with a one-time token. Saves the token round trips on every repeat visit.
 */
export function buildResumeUrl(portalUrl: string, lpUserId: string, role: LpRole, retryUrl: string, target: LaunchTarget = 'home'): string {
    const next = target === 'display' && role !== 'student' ? '/display' : roleHome(role);
    const qs = new URLSearchParams({ uid: lpUserId, next, retry: retryUrl });
    return `${portalUrl.replace(/\/+$/, '')}/sso?${qs.toString()}`;
}

/** Loose name comparison: case, spaces and dots ignored. */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
    const n = (s: string | null | undefined) => (s || '').toLowerCase().replace(/[\s.\-_'"]+/g, '');
    return n(a).length > 0 && n(a) === n(b);
}

// ── linking an existing leave-portal profile ─────────────────────────────────

export interface LpProfileRow {
    id: string;
    role: string;
    status: string;
    full_name: string;
    mobile: string;
    course_id: number | null;
    batch_id: number | null;
    roll_number: string | null;
    removed_at?: string | null;
    is_super_admin?: boolean | null;
}

export interface LinkTarget {
    kind: LpRole;
    name: string;
    /** students: our roll number */
    roll?: string;
    lpCourseId: number;
    /** students only */
    lpBatchId?: number;
    /** students: is the profile's current leave-portal batch still active? */
    currentBatchActive?: boolean;
    /** students: is the mapped batch active (a move needs it)? */
    targetBatchActive?: boolean;
    /** students: is our roll already used by another student in the mapped batch? */
    rollTakenInTarget?: boolean;
    /** staff: course ids in staff_courses for the profile */
    staffCourseIds?: number[];
}

export type LinkDecision =
    | { action: 'link'; warnings: string[] }
    | { action: 'move'; warnings: string[] }
    | { action: 'refuse'; error: string };

/**
 * What to do when the mobile already has a leave-portal profile. Linking hands
 * that account to our user through SSO, and a mobile alone does not prove who
 * someone is (siblings share a guardian's phone; a phone can be edited), so:
 *  - Never link across the student/staff line, nor to an admin / super admin → refuse.
 *  - Student in the mapped batch: link only when the roll or the name matches.
 *  - Student in another batch/course: MOVE them when it is clearly the same person
 *    (same name), their old batch is no longer active, the mapped batch is active and
 *    our roll is free there (re-enrolment). Otherwise refuse.
 *  - Staff: the leave-portal role must be the one we give (teacher / incharge), and
 *    the name must match unless the account already belongs to the mapped course.
 *  - A profile that is not active → link and warn (the leave portal refuses its login).
 * Refusals are for an admin to resolve; the reason is shown only to admins.
 */
export function decideExistingProfile(p: LpProfileRow, t: LinkTarget): LinkDecision {
    if (p.removed_at) return { action: 'refuse', error: 'This mobile belongs to a removed leave-portal account.' };
    const warnings: string[] = [];
    if (t.kind === 'student') {
        if (p.role !== 'student') {
            return { action: 'refuse', error: `Mobile ${p.mobile} belongs to a ${p.role} account ("${p.full_name}") in the leave portal — fix the student's mobile or the leave-portal account.` };
        }
        const sameBatch = p.course_id === t.lpCourseId && p.batch_id === t.lpBatchId;
        const namesMatch = sameName(p.full_name, t.name);
        if (sameBatch) {
            const rollMatches = Boolean(t.roll && p.roll_number && p.roll_number.trim() === t.roll.trim());
            if (!rollMatches && !namesMatch) {
                return { action: 'refuse', error: `Mobile ${p.mobile} already has a leave-portal student in this batch with another roll and name (roll ${p.roll_number ?? '-'}, "${p.full_name}") — a shared phone? Give this student their own mobile.` };
            }
        } else {
            const canMove = namesMatch && t.currentBatchActive === false && t.targetBatchActive === true && !t.rollTakenInTarget;
            if (canMove) {
                warnings.push(`Moved from leave-portal course ${p.course_id} / batch ${p.batch_id} (old batch expired, same name).`);
                if (p.status !== 'active') warnings.push(`Leave-portal account status is "${p.status}".`);
                return { action: 'move', warnings };
            }
            return { action: 'refuse', error: `Mobile ${p.mobile} belongs to a leave-portal student in course ${p.course_id} / batch ${p.batch_id} (roll ${p.roll_number ?? '-'}, "${p.full_name}"), not the mapped batch — fix the mobile, or move that student in the leave portal.` };
        }
    } else {
        if (p.role === 'student' || p.role === 'guard' || p.role === 'display' || p.role === 'admin' || p.is_super_admin) {
            return { action: 'refuse', error: `Mobile ${p.mobile} belongs to a ${p.is_super_admin ? 'super admin' : p.role} account ("${p.full_name}") in the leave portal.` };
        }
        if (p.role !== t.kind) {
            return { action: 'refuse', error: `Mobile ${p.mobile} belongs to a leave-portal ${p.role} ("${p.full_name}"), but this person would be ${t.kind} — change the role in the leave portal or fix the mobile.` };
        }
        const inCourse = p.course_id === t.lpCourseId || Boolean(t.staffCourseIds?.includes(t.lpCourseId));
        if (!inCourse && !sameName(p.full_name, t.name)) {
            return { action: 'refuse', error: `Mobile ${p.mobile} belongs to leave-portal ${p.role} "${p.full_name}" of another course, and the name does not match — fix the mobile.` };
        }
        if (!inCourse) warnings.push(`Leave-portal account is not assigned to the mapped course (${t.lpCourseId}) — add it there.`);
    }
    if (p.status !== 'active') warnings.push(`Leave-portal account status is "${p.status}" — it cannot sign in until it is active.`);
    return { action: 'link', warnings };
}
