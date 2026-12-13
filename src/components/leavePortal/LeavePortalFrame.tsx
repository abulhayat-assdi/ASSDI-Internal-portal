"use client";

/**
 * Shows the Leave Portal (Gate-Access-Portal, a separate site) inside the portal's page.
 *
 * The frame starts at our launcher (/api/leave-portal/launch), which checks access, makes or links
 * the person's leave-portal account and redirects with a one-time sign-in token (see
 * src/lib/leavePortal/sso.ts). The leave portal is cross-origin, so the camera (Self Scan) is
 * delegated to its origin explicitly — `allow="camera"` alone would only cover our own origin,
 * and next.config's Permissions-Policy names the same origin. `embed=1` tells the launcher that a
 * signed-out person must be sent to the login page in the whole window, not inside the frame.
 *
 * "Open in new tab" uses the launcher again: each sign-in token works only once.
 */
export default function LeavePortalFrame({ staff = false, portalOrigin }: { staff?: boolean; portalOrigin?: string }) {
    const launch = `/api/leave-portal/launch${staff ? "?as=staff" : ""}`;
    const src = `/api/leave-portal/launch?embed=1${staff ? "&as=staff" : ""}`;
    const allow = portalOrigin ? `camera ${portalOrigin}; microphone ${portalOrigin}` : "camera; microphone";
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600">
                    ছুটির আবেদন, অনুমোদন ও গেট এন্ট্রি/এক্সিট — Leave Portal-এ, আপনার এই পোর্টালের লগইনেই।
                </p>
                <a
                    href={launch}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#059669] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#047857]"
                >
                    Open in new tab ↗
                </a>
            </div>
            <iframe
                src={src}
                title="Leave Portal"
                allow={allow}
                referrerPolicy="no-referrer"
                className="block w-full min-h-[480px] rounded-xl border border-gray-200 bg-white h-[calc(100dvh-13rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-13.5rem-env(safe-area-inset-bottom))] lg:h-[calc(100dvh-9.5rem)]"
            />
        </div>
    );
}
