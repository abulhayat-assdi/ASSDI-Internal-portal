import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { COOKIES, APP_PATHS } from '@/lib/constants';
import { verifySessionToken, type JWTPayload } from '@/lib/auth';
import { extractCourseSlug, isSuperAdminHost, getCourseBySlug, isCourseUsable } from '@/lib/course';

// Node.js middleware (stable since Next 15.2) — required because course
// resolution below hits Postgres via Prisma, which needs the Node runtime.
export const runtime = 'nodejs';

const PUBLIC_API_ROUTES = [
    '/api/incubation/public/',
    '/api/competitions/public/', // shared results: the link's secret token is checked by the route
    '/api/live-chat/public/',
    '/api/pronunciation/launch', // checks the session itself; signed-out browsers go to the login page
    '/api/leave-portal/launch', // Leave Portal SSO: checks the session itself, like the pronunciation launch
    '/live-chat/',
    '/api/health',
    // Android app location batches: authenticated by a per-track bearer token,
    // never by the session cookie (see src/lib/tracking/server.ts).
    '/api/tracking/ingest',
    // Android app: list of course hosts it may trust (public course slugs only).
    '/api/app/hosts',
    // Android app: latest published release for the in-app update notice.
    '/api/app/version',
    // Authenticates with CRON_SECRET, not a session — there is no user behind it.
    '/api/cron/',
    '/api/chat',
    '/api/auth/register',
    '/api/auth/session',
    '/api/auth/batches',
    '/api/auth/login',
    '/api/auth/reset-password',
    '/api/auth/impersonate', // super-admin "login as admin" token exchange (pre-session)
    '/api/setup',
    '/api/cv/public/',
    '/api/cv/admin/templates',
    '/api/deployments/pixel',
    '/api/deployments/serve-site',
    '/api/student-form/',
    '/api/typing-exam/public/',
    // File serving: these three authorize per-path themselves (see
    // @/lib/fileAccess) because the `/uploads/:path*` rewrite in next.config
    // reaches /api/uploads without an /api prefix on the incoming URL. Doing
    // the check in one place keeps both entry points consistent; a blanket
    // 401 here would instead break public branding and instructor photos.
    '/api/uploads/',
    '/api/file',
    '/api/serve-image',
];

/**
 * Cross-origin write guard.
 *
 * Session cookies are SameSite=Lax, which stops other *sites* from posting
 * with them — but every student's deployed mini-site lives on a subdomain of
 * the same registrable domain, so it counts as same-site and its cookies do
 * ride along. A student could therefore host a page that silently POSTs to
 * /api/admin/... whenever a teacher visits it.
 *
 * So: for any state-changing API call, the Origin must be this exact host.
 * Requests with no Origin at all are allowed through — non-browser clients
 * (curl, the healthcheck) send none, and a browser always sends one on a
 * cross-origin write.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Write routes that never read the session cookie, so a cross-origin caller gains nothing.
const COOKIELESS_WRITE_ROUTES = ['/api/tracking/ingest'];

function isCrossOriginWrite(request: NextRequest, host: string): boolean {
    if (SAFE_METHODS.has(request.method)) return false;
    if (!request.nextUrl.pathname.startsWith('/api')) return false;
    if (COOKIELESS_WRITE_ROUTES.includes(request.nextUrl.pathname)) return false;

    // Sec-Fetch-Site is the precise signal where it exists (all current
    // browsers); Origin is the fallback for the rest.
    const site = request.headers.get('sec-fetch-site');
    if (site) return site !== 'same-origin' && site !== 'none';

    const origin = request.headers.get('origin');
    if (!origin) return false;
    try {
        return new URL(origin).host !== host;
    } catch {
        return true;
    }
}

/**
 * Waits for an upload's body to arrive in full before the middleware returns.
 *
 * Next 15's Node middleware hands the route handler a copy of the request body
 * that it fills while the middleware runs. If the middleware finishes while a
 * slow client is still uploading, the route gets a broken body: req.formData()
 * fails ("upload didn't fully reach the server") or Next throws "Response body
 * object should not be disturbed or locked". A fast connection never hits it,
 * so small files deploy fine and a ~600KB file fails on a slow line.
 * Reading the middleware's copy to the end makes Next finish the route's copy
 * first. Reproduced and verified against next@15.5.26 with a throttled upload.
 */
async function drainUploadBody(request: NextRequest): Promise<void> {
    if (SAFE_METHODS.has(request.method) || !request.body) return;
    const type = request.headers.get('content-type') ?? '';
    if (!type.startsWith('multipart/form-data') && !type.startsWith('application/octet-stream')) return;
    try {
        await request.arrayBuffer();
    } catch {
        // The client dropped mid-upload; the route reports it as incomplete.
    }
}

const isPublicAssetPath = (pathname: string) =>
    pathname.startsWith('/_next') ||
    pathname.startsWith('/images') ||
    pathname.startsWith('/cv/') ||
    pathname === '/favicon.ico';

const isPublicRoute = (pathname: string) =>
    isPublicAssetPath(pathname) || PUBLIC_API_ROUTES.some((route) => pathname.startsWith(route));

/**
 * Any subdomain at all, no course lookup — this is the pre-existing
 * "mini-netlify" student site hosting feature. It's unrelated to courses and
 * is only consulted as a fallback once a course-slug lookup has missed, so a
 * student's deployment subdomain keeps working exactly as before.
 */
function rewriteToDeploymentServe(request: NextRequest, subdomain: string, pathname: string) {
    const serveUrl = new URL('/api/deployments/serve-site', request.url);
    serveUrl.searchParams.set('subdomain', subdomain);
    serveUrl.searchParams.set('path', pathname);
    return NextResponse.rewrite(serveUrl);
}

async function verifyAndGetPayload(token: string): Promise<JWTPayload | undefined> {
    // Signature alone is not enough: verifySessionToken also rejects tokens
    // belonging to deleted/disabled accounts and to revoked sessions.
    return (await verifySessionToken(token)) ?? undefined;
}

function getSessionPayload(request: NextRequest): Promise<JWTPayload | undefined> | undefined {
    const token = request.cookies.get(COOKIES.SESSION)?.value;
    const hasSessionShape = typeof token === 'string' && token.split('.').length === 3 && token.length > 50;
    return hasSessionShape ? verifyAndGetPayload(token!) : undefined;
}

/** Legacy single-tenant guard, unchanged — used for the bare root domain until it becomes the course directory. */
async function legacySingleTenantGuard(request: NextRequest): Promise<NextResponse> {
    const { pathname } = request.nextUrl;

    if (isPublicRoute(pathname)) {
        return NextResponse.next();
    }

    const isDashboardPath = pathname.startsWith(APP_PATHS.DASHBOARD);
    const isStudentPath = pathname.startsWith(APP_PATHS.STUDENT_DASHBOARD);
    const isAuthPage = pathname === APP_PATHS.LOGIN || pathname === APP_PATHS.STUDENT_LOGIN;
    const isApiRequest = pathname.startsWith('/api');

    const payload = await getSessionPayload(request);
    const role = payload?.role;

    if (isAuthPage && role) {
        return NextResponse.redirect(
            new URL(role === 'student' ? APP_PATHS.STUDENT_DASHBOARD : APP_PATHS.DASHBOARD, request.url)
        );
    }

    if (!role) {
        if (isApiRequest) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (isStudentPath) return NextResponse.redirect(new URL(APP_PATHS.STUDENT_LOGIN, request.url));
        if (isDashboardPath) return NextResponse.redirect(new URL(APP_PATHS.LOGIN, request.url));
    }

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', pathname);
    return NextResponse.next({ request: { headers: requestHeaders } });
}

const SUPER_ADMIN_LOGIN_PATH = '/super-admin/login';
const SUPER_ADMIN_HOME_PATH = '/super-admin';

/** Super-admin host guard — only super_admin sessions may pass; everyone else goes to its login page. */
async function superAdminGuard(request: NextRequest): Promise<NextResponse> {
    const { pathname } = request.nextUrl;

    // NextResponse.next() header mutations only affect the *response* sent to
    // the browser — they never reach downstream Route Handlers or Server
    // Components. To make x-is-super-admin-host visible to req.headers /
    // headers() further down the pipeline, it has to go through the
    // `request` init option, which re-signs the request itself.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-is-super-admin-host', '1');
    const passThrough = () => {
        const res = NextResponse.next({ request: { headers: requestHeaders } });
        res.headers.set('x-is-super-admin-host', '1');
        return res;
    };

    if (isPublicRoute(pathname)) {
        return passThrough();
    }

    const isLoginPage = pathname === SUPER_ADMIN_LOGIN_PATH;
    const isApiRequest = pathname.startsWith('/api');

    const payload = await getSessionPayload(request);
    const isSuperAdmin = payload?.role === 'super_admin';

    if (isLoginPage && isSuperAdmin) {
        return NextResponse.redirect(new URL(SUPER_ADMIN_HOME_PATH, request.url));
    }

    if (!isSuperAdmin) {
        let response: NextResponse;
        if (isApiRequest) {
            response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        } else if (isLoginPage) {
            response = passThrough();
        } else {
            response = NextResponse.redirect(new URL(SUPER_ADMIN_LOGIN_PATH, request.url));
        }
        if (payload) {
            // A course-scoped (or otherwise non-super-admin) session cookie
            // has no business on this host — clear it.
            response.cookies.delete(COOKIES.SESSION);
        }
        return response;
    }

    return passThrough();
}

/** Course-subdomain guard — same shape as the legacy guard, plus a course-match check on top of role. */
async function courseGuard(request: NextRequest, course: { id: string; slug: string }): Promise<NextResponse> {
    const { pathname } = request.nextUrl;

    // See the matching comment in superAdminGuard: response.headers.set()
    // never reaches downstream Route Handlers/Server Components — only the
    // `request` init option on NextResponse.next() does.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-course-id', course.id);
    requestHeaders.set('x-course-slug', course.slug);
    // Lets a shared Typing Adventure page know whether it is the student's
    // copy or the teacher's own-practice copy (see lib/typing-game/base.ts).
    requestHeaders.set('x-pathname', pathname);
    const passThrough = () => {
        const res = NextResponse.next({ request: { headers: requestHeaders } });
        res.headers.set('x-course-id', course.id);
        res.headers.set('x-course-slug', course.slug);
        return res;
    };

    if (isPublicRoute(pathname)) {
        return passThrough();
    }

    const isDashboardPath = pathname.startsWith(APP_PATHS.DASHBOARD);
    const isStudentPath = pathname.startsWith(APP_PATHS.STUDENT_DASHBOARD);
    const isAuthPage = pathname === APP_PATHS.LOGIN || pathname === APP_PATHS.STUDENT_LOGIN;
    const isApiRequest = pathname.startsWith('/api');

    const payload = await getSessionPayload(request);
    // super_admin sessions are never valid on a course subdomain — they operate
    // from the admin host (and, later, via short-lived impersonation tokens).
    const sessionMatchesCourse = !!payload && payload.role !== 'super_admin' && payload.courseId === course.id;
    const role = sessionMatchesCourse ? payload!.role : undefined;

    if (isAuthPage && role) {
        return NextResponse.redirect(
            new URL(role === 'student' ? APP_PATHS.STUDENT_DASHBOARD : APP_PATHS.DASHBOARD, request.url)
        );
    }

    if (!role) {
        let response: NextResponse;
        if (isApiRequest) {
            response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        } else if (isStudentPath) {
            response = NextResponse.redirect(new URL(APP_PATHS.STUDENT_LOGIN, request.url));
        } else if (isDashboardPath) {
            response = NextResponse.redirect(new URL(APP_PATHS.LOGIN, request.url));
        } else {
            response = passThrough();
        }
        // A cookie that exists but doesn't belong to this course (e.g. left
        // over from another course's subdomain) — clear it so it stops
        // getting resent here.
        if (payload && !sessionMatchesCourse) {
            response.cookies.delete(COOKIES.SESSION);
        }
        return response;
    }

    return passThrough();
}

/** Typing Adventure / Typing Exam are hidden inside the Android app (UA marker AsmPortalApp). */
const APP_HIDDEN_STUDENT_PATHS = ['/student-dashboard/typing-game', '/student-dashboard/typing-exam'];

function isAppHiddenPath(request: NextRequest): boolean {
    const { pathname } = request.nextUrl;
    if (!(request.headers.get('user-agent') || '').includes('AsmPortalApp')) return false;
    return APP_HIDDEN_STUDENT_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';

    if (isAppHiddenPath(request)) {
        return NextResponse.redirect(new URL(APP_PATHS.STUDENT_DASHBOARD, request.url));
    }

    // 0. Reject cross-origin writes before any of the guards below run, so a
    // sibling subdomain can't ride a teacher's cookie into a mutating route.
    if (isCrossOriginWrite(request, host)) {
        return NextResponse.json({ error: 'Cross-origin request blocked' }, { status: 403 });
    }

    await drainUploadBody(request);

    // 1. Reserved super-admin host (admin.<base domain>) — no course resolution.
    if (isSuperAdminHost(host)) {
        return superAdminGuard(request);
    }

    // 2. Course subdomain resolution.
    const courseSlug = extractCourseSlug(host);
    if (courseSlug) {
        const course = await getCourseBySlug(courseSlug);

        if (!course || !isCourseUsable(course)) {
            // Not a known/active course — fall back to the pre-existing
            // student mini-site deployment hosting under the same subdomain.
            return rewriteToDeploymentServe(request, courseSlug, pathname);
        }

        return courseGuard(request, course);
    }

    // 3. Bare root domain — still the old single-tenant site until Step 5
    // replaces it with the course directory.
    return legacySingleTenantGuard(request);
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico).*)',
    ],
};
