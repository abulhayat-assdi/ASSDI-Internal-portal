import 'server-only';
import { getLeavePortalConfig, type LeavePortalConfig } from './config';

/**
 * Minimal fetch client for the leave portal's Supabase project, using the
 * service-role key (bypasses its RLS — so every query here must filter itself).
 *  - PostgREST:  /rest/v1/<table>, /rest/v1/rpc/<fn>
 *  - GoTrue admin: /auth/v1/admin/users, /auth/v1/admin/generate_link
 * No dependency; 10 s timeout; errors are LeavePortalError with a safe message
 * (the key is never put in a message or log).
 */

export const LEAVE_PORTAL_TIMEOUT_MS = 10_000;

export type LeavePortalErrorKind = 'not_configured' | 'timeout' | 'network' | 'http' | 'bad_response';

export class LeavePortalError extends Error {
    readonly kind: LeavePortalErrorKind;
    readonly status: number;
    /** PostgREST / GoTrue error code when one was given (e.g. "23505", "email_exists") */
    readonly code: string;

    constructor(kind: LeavePortalErrorKind, message: string, status = 0, code = '') {
        super(message);
        this.name = 'LeavePortalError';
        this.kind = kind;
        this.status = status;
        this.code = code;
    }
}

function requireConfig(): LeavePortalConfig {
    const cfg = getLeavePortalConfig();
    if (!cfg) throw new LeavePortalError('not_configured', 'Leave portal is not configured (LEAVE_PORTAL_SUPABASE_URL / LEAVE_PORTAL_SERVICE_ROLE_KEY).');
    return cfg;
}

/** Strips anything key-like from text that came back from the server. */
function scrub(text: string, cfg: LeavePortalConfig): string {
    let out = text.length > 300 ? `${text.slice(0, 300)}…` : text;
    if (cfg.serviceRoleKey) out = out.split(cfg.serviceRoleKey).join('[key]');
    return out.replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[jwt]');
}

async function request<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    const cfg = requireConfig();
    const headers: Record<string, string> = {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
    };
    let res: Response;
    try {
        res = await fetch(`${cfg.supabaseUrl}${path}`, {
            method: init.method || 'GET',
            headers,
            body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
            cache: 'no-store',
            signal: AbortSignal.timeout(LEAVE_PORTAL_TIMEOUT_MS),
        });
    } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name === 'TimeoutError' || name === 'AbortError') {
            throw new LeavePortalError('timeout', `Leave portal did not answer within ${LEAVE_PORTAL_TIMEOUT_MS / 1000}s.`);
        }
        throw new LeavePortalError('network', 'Leave portal could not be reached.');
    }

    const text = await res.text();
    let data: unknown = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            if (res.ok) throw new LeavePortalError('bad_response', 'Leave portal sent an unreadable answer.', res.status);
        }
    }
    if (!res.ok) {
        const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
        const msg = String(d.message || d.msg || d.error_description || d.error || text || res.statusText || 'error');
        const code = String(d.code || d.error_code || '');
        throw new LeavePortalError('http', `Leave portal error ${res.status}: ${scrub(msg, cfg)}`, res.status, code);
    }
    return data as T;
}

// ── PostgREST ────────────────────────────────────────────────────────────────

export type QueryParams = Array<[string, string]> | Record<string, string>;

function qs(params: QueryParams): string {
    const sp = new URLSearchParams(Array.isArray(params) ? params : Object.entries(params));
    const s = sp.toString();
    return s ? `?${s}` : '';
}

/** PostgREST `in.(...)` value; values are double-quoted so commas/dots are safe. */
export function inList(values: Array<string | number>): string {
    return `in.(${values.map((v) => (typeof v === 'number' ? String(v) : `"${String(v).replace(/["\\]/g, '')}"`)).join(',')})`;
}

/** GET /rest/v1/<table>?<params> → rows. Use PostgREST filter syntax (`eq.`, `in.(…)`, `order`, `select`). */
export async function select<T>(table: string, params: QueryParams): Promise<T[]> {
    const rows = await request<T[]>(`/rest/v1/${encodeURIComponent(table)}${qs(params)}`);
    if (!Array.isArray(rows)) throw new LeavePortalError('bad_response', `Leave portal: ${table} did not return a list.`);
    return rows;
}

/** Supabase caps a response at 1000 rows by default (db-max-rows). */
export const PAGE_SIZE = 1000;

/** All rows of a query, page by page (adds `order=id.asc` when no order was given so pages are stable). */
export async function selectAll<T>(table: string, params: Array<[string, string]>, maxRows = 20_000): Promise<T[]> {
    const base = params.some(([k]) => k === 'order') ? params : [...params, ['order', 'id.asc'] as [string, string]];
    const out: T[] = [];
    for (let offset = 0; offset < maxRows; offset += PAGE_SIZE) {
        const page = await select<T>(table, [...base, ['limit', String(PAGE_SIZE)], ['offset', String(offset)]]);
        out.push(...page);
        if (page.length < PAGE_SIZE) break;
    }
    return out;
}

/** Splits a long id list into chunks so URLs stay short; pages through and concatenates the results. */
export async function selectIn<T>(table: string, column: string, ids: Array<string | number>, params: Array<[string, string]>, chunk = 80): Promise<T[]> {
    const out: T[] = [];
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += chunk) {
        const part = unique.slice(i, i + chunk);
        out.push(...(await selectAll<T>(table, [...params, [column, inList(part)]])));
    }
    return out;
}

export async function insert<T>(table: string, rows: unknown, returning = true): Promise<T[]> {
    const res = await request<T[] | null>(`/rest/v1/${encodeURIComponent(table)}`, {
        method: 'POST',
        body: rows,
        headers: { Prefer: returning ? 'return=representation' : 'return=minimal' },
    });
    return Array.isArray(res) ? res : [];
}

/** PATCH /rest/v1/<table>?<filters>. Always pass a filter — PostgREST would otherwise refuse (or update all). */
export async function update<T>(table: string, filters: QueryParams, patch: Record<string, unknown>): Promise<T[]> {
    const q = qs(filters);
    if (!q) throw new LeavePortalError('bad_response', 'Refusing an update without a filter.');
    const res = await request<T[] | null>(`/rest/v1/${encodeURIComponent(table)}${q}`, {
        method: 'PATCH',
        body: patch,
        headers: { Prefer: 'return=representation' },
    });
    return Array.isArray(res) ? res : [];
}

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    return request<T>(`/rest/v1/rpc/${encodeURIComponent(fn)}`, { method: 'POST', body: args });
}

// ── GoTrue admin ─────────────────────────────────────────────────────────────

export interface GoTrueUser {
    id: string;
    email?: string;
    banned_until?: string | null;
    app_metadata?: Record<string, unknown>;
    user_metadata?: Record<string, unknown>;
}

export interface CreateUserInput {
    email: string;
    password: string;
    email_confirm: boolean;
    user_metadata: Record<string, unknown>;
    app_metadata: Record<string, unknown>;
}

export async function adminCreateUser(input: CreateUserInput): Promise<GoTrueUser> {
    const res = await request<GoTrueUser & { user?: GoTrueUser }>('/auth/v1/admin/users', { method: 'POST', body: input });
    const user = res?.user ?? res;
    if (!user?.id) throw new LeavePortalError('bad_response', 'Leave portal did not return the new user.');
    return user;
}

export async function adminGetUser(id: string): Promise<GoTrueUser> {
    const res = await request<GoTrueUser & { user?: GoTrueUser }>(`/auth/v1/admin/users/${encodeURIComponent(id)}`);
    const user = res?.user ?? res;
    if (!user?.id) throw new LeavePortalError('bad_response', 'Leave portal did not return the user.');
    return user;
}

export interface GeneratedLink {
    userId: string;
    hashedToken: string;
    verificationType: string;
}

/**
 * POST /auth/v1/admin/generate_link {type:'magiclink', email}. GoTrue returns
 * the link fields at the top level (supabase-js moves them under `properties`);
 * both shapes are accepted. Only call this for an email that already exists —
 * a magic link for an unknown email would sign up a bare login.
 */
export async function adminGenerateMagicLink(email: string): Promise<GeneratedLink> {
    const res = await request<Record<string, unknown>>('/auth/v1/admin/generate_link', {
        method: 'POST',
        body: { type: 'magiclink', email },
    });
    const props = (res?.properties && typeof res.properties === 'object' ? res.properties : res) as Record<string, unknown>;
    const user = (res?.user && typeof res.user === 'object' ? res.user : res) as Record<string, unknown>;
    const hashedToken = String(props?.hashed_token || '');
    if (!hashedToken) throw new LeavePortalError('bad_response', 'Leave portal did not return a sign-in token.');
    return { userId: String(user?.id || ''), hashedToken, verificationType: String(props?.verification_type || 'magiclink') };
}
