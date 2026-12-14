import { NextRequest, NextResponse } from "next/server";
import { buildLeavePortalLaunch } from "@/lib/leavePortal/sso";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/leave-portal/launch[?as=staff][&embed=1][&to=display]
 * Signs the portal user into the Leave Portal (Gate-Access-Portal) with a
 * one-time magic-link token: 302 → <LEAVE_PORTAL_URL>/sso?token_hash=…&type=magiclink&next=/student|/teacher|/incharge.
 * Public in middleware (like the pronunciation launcher) so a signed-out
 * browser is sent to the login page; the session is checked here.
 *
 * Repeat visits open quickly: the first answer sends the browser to the leave
 * portal with the account id only; if that browser is already logged in as
 * that account it goes straight in, otherwise it comes back here with fresh=1
 * and gets a one-time token as usual.
 *
 * to=display: staff land on the leave portal's live gate display (who is outside,
 * on leave, late) instead of their home page. Ignored for students.
 *
 * embed=1: opened inside the frame on the portal's leave page. The login page
 * refuses to be framed, so a signed-out person is sent there in the whole window.
 */
export async function GET(req: NextRequest) {
    const asStaff = req.nextUrl.searchParams.get("as") === "staff";
    const embedded = req.nextUrl.searchParams.get("embed") === "1";
    const target = req.nextUrl.searchParams.get("to") === "display" ? "display" : "home";
    const fresh = req.nextUrl.searchParams.get("fresh") === "1";
    let result;
    try {
        result = await buildLeavePortalLaunch(req, asStaff, target, fresh ? undefined : retryUrl(req));
    } catch (err) {
        console.error("[leave-portal] launch failed:", err instanceof Error ? err.message : "unknown");
        return page(502, "Leave Portal এখন খোলা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।");
    }
    if (result.ok) return redirect(result.location);
    if (result.reason === "signed_out") return embedded ? leaveFrame(result.loginPath) : redirect(result.loginPath);
    return page(result.status, result.message);
}

/** This launcher's own public URL with fresh=1 (behind the proxy, from the forwarded host). */
function retryUrl(req: NextRequest): string | undefined {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    if (!host) return undefined;
    const local = /^(localhost|[^:]+\.localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const proto = local ? "http" : "https";
    const qs = new URLSearchParams(req.nextUrl.searchParams);
    qs.set("fresh", "1");
    return `${proto}://${host}/api/leave-portal/launch?${qs.toString()}`;
}

/** Sends the whole window (not just the frame) to `path`, a fixed portal path. */
function leaveFrame(path: string) {
    const target = JSON.stringify(path);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Leave Portal</title></head>
<body><script>(window.top || window).location.href = ${target};</script><p><a href="${path}" target="_top">Log in</a></p></body></html>`;
    return new NextResponse(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function redirect(location: string) {
    return new NextResponse(null, {
        status: 302,
        headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
}

function page(status: number, message: string) {
    const safe = message.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Leave Portal</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f7f9;color:#1f2937;margin:0;display:grid;place-items:center;min-height:100vh;padding:16px}main{background:#fff;border-radius:12px;padding:28px;max-width:420px;box-shadow:0 1px 3px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 12px}a{color:#2563eb}@media (prefers-color-scheme:dark){body{background:#111827;color:#e5e7eb}main{background:#1f2937}a{color:#93c5fd}}</style></head>
<body><main><h1>Leave Portal</h1><p>${safe}</p><p><a href="/" target="_top">পোর্টালে ফিরে যান</a></p></main></body></html>`;
    return new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
