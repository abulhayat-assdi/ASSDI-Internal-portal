import 'server-only';
import type { NextRequest } from 'next/server';
import { getSessionUser, type JWTPayload } from '@/lib/auth';
import { extractCourseSlug, getCourseBySlug, isCourseUsable } from '@/lib/course';
import { isFeatureEnabled } from '@/lib/features';
import { isBlockingStatus } from '@/lib/studentAccess';
import { withCourseContext } from '@/lib/db';
import { LEAVE_PORTAL_FEATURE } from './accounts';
import { LeavePortalError, adminGenerateMagicLink, adminGetUser } from './client';
import { getLeavePortalConfig } from './config';
import { buildResumeUrl, buildSsoUrl, leavePortalRoleFor, type LaunchTarget, type LpRole } from './compute';
import { ensureStaffAccount, ensureStudentAccount } from './provision';

/**
 * SSO into the leave portal: the signed-in portal user gets (or is linked to)
 * a leave-portal account, GoTrue makes a one-time magic-link token for it, and
 * the browser goes to `${LEAVE_PORTAL_URL}/sso?token_hash=…&type=magiclink&next=/role`.
 * The leave portal's /sso page calls supabase.auth.verifyOtp({ token_hash, type }).
 */

export type LeavePortalLaunchResult =
    | { ok: true; location: string; role: LpRole }
    | { ok: false; reason: 'signed_out'; loginPath: string }
    | { ok: false; reason: 'denied'; status: number; message: string };

function denied(status: number, message: string): LeavePortalLaunchResult {
    return { ok: false, reason: 'denied', status, message };
}

/** The role the user gets in the leave portal (null = may not open it). */
export function launchRoleFor(user: JWTPayload): LpRole | null {
    return leavePortalRoleFor(user);
}

/** Magic-link SSO URL for an existing leave-portal user id. */
export async function ssoUrlForUser(lpUserId: string, role: LpRole, target: LaunchTarget = 'home'): Promise<string> {
    const cfg = getLeavePortalConfig();
    if (!cfg) throw new LeavePortalError('not_configured', 'Leave portal is not configured.');
    // Never generate a link for an unknown email (GoTrue would sign up a bare login): read the user first.
    const user = await adminGetUser(lpUserId);
    const email = (user.email || '').toLowerCase();
    if (!email || email.startsWith('removed+')) throw new LeavePortalError('http', 'This leave-portal account was removed.', 410);
    if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) {
        throw new LeavePortalError('http', 'This leave-portal account is blocked.', 403);
    }
    const link = await adminGenerateMagicLink(email);
    if (link.userId && link.userId !== lpUserId) throw new LeavePortalError('bad_response', 'Leave portal returned a token for a different account.');
    return buildSsoUrl(cfg.portalUrl, link.hashedToken, role, target);
}

/**
 * `retryUrl` set → quick open (see buildResumeUrl): no token is made now; the leave portal reuses the
 * browser's existing login of this same account, or comes back to `retryUrl` for a token.
 */
export async function buildLeavePortalLaunch(
    req: NextRequest,
    asStaff: boolean,
    target: LaunchTarget = 'home',
    retryUrl?: string,
): Promise<LeavePortalLaunchResult> {
    const loginPath = asStaff ? '/login' : '/student-login';
    const user = await getSessionUser(req);
    if (!user?.courseId || user.role === 'super_admin') return { ok: false, reason: 'signed_out', loginPath };

    const slug = extractCourseSlug(req.headers.get('x-forwarded-host') || req.headers.get('host') || '');
    const course = slug ? await getCourseBySlug(slug) : null;
    if (!course || course.id !== user.courseId || !isCourseUsable(course)) return { ok: false, reason: 'signed_out', loginPath };

    if (!isFeatureEnabled(course.settings, LEAVE_PORTAL_FEATURE)) return denied(403, 'এই কোর্সে Leave Portal চালু নেই।');
    if (!getLeavePortalConfig()) return denied(503, 'Leave Portal এখনো সেট-আপ করা হয়নি। অ্যাডমিনকে জানান।');

    const role = launchRoleFor(user);
    if (!role) return denied(403, 'আপনার এই অ্যাকাউন্ট দিয়ে Leave Portal খোলা যাবে না।');

    const courseId = course.id;
    let result;
    if (role === 'student') {
        const enrolment = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.batchStudent.findFirst({
                where: { courseId, batchName: user.studentBatchName || '', roll: user.studentRoll || '' },
                select: { id: true, courseStatus: true },
            }),
        );
        if (!enrolment || isBlockingStatus(enrolment.courseStatus)) return denied(403, 'চলমান ব্যাচে ভর্তি থাকলেই Leave Portal খোলা যাবে।');
        result = await ensureStudentAccount(courseId, enrolment.id);
    } else {
        result = await ensureStaffAccount(courseId, user.id, role);
    }
    if (result.status === 'ERROR' || !result.lpUserId) {
        console.warn('[leave-portal] account not ready:', result.message);
        // The reason can name another person's account (whose mobile it is), so
        // only admins see it here; everyone else sees it via the admin's problem list.
        const detail = role === 'incharge' ? `: ${result.message}` : '। আপনার প্রোফাইলের মোবাইল নম্বর ঠিক আছে কি না দেখুন';
        return denied(409, `Leave Portal অ্যাকাউন্ট তৈরি/সংযোগ করা যায়নি${detail} — অ্যাডমিনকে জানান।`);
    }
    if (retryUrl) {
        const cfg = getLeavePortalConfig();
        if (cfg) return { ok: true, location: buildResumeUrl(cfg.portalUrl, result.lpUserId, role, retryUrl, target), role };
    }
    const location = await ssoUrlForUser(result.lpUserId, role, target);
    return { ok: true, location, role };
}
