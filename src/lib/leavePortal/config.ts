/**
 * Leave portal (Gate-Access-Portal, a separate Supabase cloud project) — server
 * settings. All three come from the environment and are server-only; the
 * service-role key must never reach a browser or a log line.
 */

export const DEFAULT_LEAVE_PORTAL_URL = 'https://leave-portal.tasm-skill.asf.bd';

/** Must match login_email_domain() in the leave portal's SQL (0002_auth_rls.sql). */
export const LEAVE_PORTAL_LOGIN_EMAIL_DOMAIN = 'leave.assunnahfoundation.org';

export interface LeavePortalConfig {
    /** https://<project>.supabase.co — no trailing slash */
    supabaseUrl: string;
    serviceRoleKey: string;
    /** The leave portal's own web address (Cloudflare Pages), no trailing slash */
    portalUrl: string;
}

function trimSlash(s: string): string {
    return s.trim().replace(/\/+$/, '');
}

/** The leave portal web address (always set: falls back to the default). */
export function leavePortalUrl(): string {
    return trimSlash(process.env.LEAVE_PORTAL_URL || '') || DEFAULT_LEAVE_PORTAL_URL;
}

/** Origin of the leave portal web address, e.g. for iframe `allow` lists. */
export function leavePortalOrigin(): string {
    try {
        return new URL(leavePortalUrl()).origin;
    } catch {
        return new URL(DEFAULT_LEAVE_PORTAL_URL).origin;
    }
}

/** Null when the Supabase URL or service key is missing. */
export function getLeavePortalConfig(): LeavePortalConfig | null {
    const supabaseUrl = trimSlash(process.env.LEAVE_PORTAL_SUPABASE_URL || '');
    const serviceRoleKey = (process.env.LEAVE_PORTAL_SERVICE_ROLE_KEY || '').trim();
    if (!supabaseUrl || !serviceRoleKey) return null;
    if (!/^https?:\/\//i.test(supabaseUrl)) return null;
    return { supabaseUrl, serviceRoleKey, portalUrl: leavePortalUrl() };
}

export function isConfigured(): boolean {
    return getLeavePortalConfig() !== null;
}

/** The login email the leave portal uses for a mobile number. */
export function loginEmailFor(mobile: string): string {
    return `${mobile}@${LEAVE_PORTAL_LOGIN_EMAIL_DOMAIN}`;
}
