import type { NextConfig } from "next";

// The deployed domain, read at build time from the environment (the Dockerfile
// takes it as a build ARG). Hardcoding it here previously meant that moving to
// a new domain broke Server Actions — Next rejects an action whose Origin is
// not in allowedOrigins — and stopped next/image from optimising anything
// served off the new host.
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'tasm-skill.asf.bd';

// The Leave Portal (Gate-Access-Portal) opens in a cross-origin frame on the
// leave pages and needs the camera there for Self Scan. A Permissions-Policy
// of camera=() on the parent page would block it even with allow="camera", so
// its origin is allowed explicitly. Read at build time; the default is the live one.
const LEAVE_PORTAL_ORIGIN = (() => {
    try {
        return new URL(process.env.LEAVE_PORTAL_URL || 'https://leave-portal.tasm-skill.asf.bd').origin;
    } catch {
        return 'https://leave-portal.tasm-skill.asf.bd';
    }
})();

const nextConfig: NextConfig = {
    outputFileTracingRoot: process.cwd(),
    output: 'standalone',
    eslint: {
        // Still on: the remaining failures are all @typescript-eslint
        // no-empty-object-type in UI prop types, which are cosmetic. Type
        // errors, the ones that actually break a deploy, are enforced below.
        ignoreDuringBuilds: true,
    },
    typescript: {
        // A type error must fail the build. It was suppressed while the
        // typing-game routes exported non-handler symbols; that's fixed, and
        // `tsc --noEmit` is clean, so the guard is back on.
        ignoreBuildErrors: false,
    },
    // Prevent these packages from being bundled for server-side rendering
    // nodemailer is reached from instrumentation.ts, which Next also compiles
    // for the edge/client fallback — where its node:child_process import cannot
    // be resolved. Keeping it external stops it being bundled there at all.
    serverExternalPackages: ['@prisma/client', '@react-pdf/renderer', 'exceljs', 'sharp', 'unzipper', 'cheerio', 'nodemailer'],
    experimental: {
        serverActions: {
            allowedOrigins: [
                BASE_DOMAIN,
                `www.${BASE_DOMAIN}`,
                // Every course lives on its own subdomain.
                `*.${BASE_DOMAIN}`,
                'localhost:3000',
            ],
            bodySizeLimit: '100mb',
        },
        // Every request passes through the (Node) middleware, and Next only
        // hands the first 10MB of a body through it by default — anything
        // past that is silently cut off, so a 10MB+ deployment ZIP reached
        // /api/deployments truncated and failed to parse. Keep this above
        // MAX_DEPLOY_SIZE_MB plus multipart overhead.
        middlewareClientMaxBodySize: '100mb',
    },
    images: {
        minimumCacheTTL: 604800,
        formats: ['image/avif', 'image/webp'],
        deviceSizes: [640, 750, 828, 1080, 1200, 1920],
        imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
        remotePatterns: [
            { protocol: 'https', hostname: 'firebasestorage.googleapis.com', pathname: '/**' },
            { protocol: 'https', hostname: 'firebasestorage.app', pathname: '/**' },
            { protocol: 'https', hostname: '**.firebasestorage.app', pathname: '/**' },
            { protocol: 'https', hostname: 'images.unsplash.com', pathname: '/**' },
            { protocol: 'https', hostname: 'img.youtube.com', pathname: '/**' },
            { protocol: 'https', hostname: 'drive.google.com', pathname: '/**' },
            { protocol: 'https', hostname: 'lh3.googleusercontent.com', pathname: '/**' },
            { protocol: 'https', hostname: BASE_DOMAIN, pathname: '/**' },
            { protocol: 'https', hostname: `*.${BASE_DOMAIN}`, pathname: '/**' },
            { protocol: 'http', hostname: 'localhost', pathname: '/**' },
        ],
    },
    async headers() {
        return [
            // Location is denied everywhere except the student portal. It has to
            // be allowed for the whole portal, not only the incubation workspace:
            // a Permissions-Policy is fixed when the document first loads, and
            // students reach the workspace through client-side navigation.
            {
                source: '/:path*',
                headers: [
                    { key: 'X-Frame-Options', value: 'DENY' },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
                    // HSTS only takes effect behind HTTPS (Nginx/Caddy). Safe to send always.
                    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
                ],
            },
            // The microphone is for Bangla Pronunciation, which runs in a frame on
            // these pages (same site, /pronunciation). Like location above, it has
            // to be allowed for the whole area because of client-side navigation.
            {
                source: '/student-dashboard/:path*',
                headers: [{ key: 'Permissions-Policy', value: `camera=("${LEAVE_PORTAL_ORIGIN}"), microphone=(self "${LEAVE_PORTAL_ORIGIN}"), geolocation=(self)` }],
            },
            {
                source: '/dashboard/:path*',
                headers: [{ key: 'Permissions-Policy', value: `camera=("${LEAVE_PORTAL_ORIGIN}"), microphone=(self "${LEAVE_PORTAL_ORIGIN}"), geolocation=()` }],
            },
            // The Bangla Pronunciation launcher answers inside that frame (its
            // "can't open" page), so the portal's own pages may frame it.
            {
                source: '/api/pronunciation/launch',
                headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
            },
            // Same for the Leave Portal launcher (its error / "log in" pages answer inside the frame).
            {
                source: '/api/leave-portal/launch',
                headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
            },
            // Stored files (PDF, images, video) open inside the homework review
            // window, a frame on the portal's own pages. HTML/SVG homework keeps
            // its own CSP (sandbox + frame-ancestors 'none'), so it still can't
            // be framed.
            { source: '/api/file', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
            { source: '/api/uploads/:path*', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
            { source: '/uploads/:path*', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
        ];
    },
    async rewrites() {
        return [
            // Serve uploaded files through API route (standalone mode doesn't serve
            // runtime-written public/ files reliably as static assets)
            {
                source: '/uploads/:path*',
                destination: '/api/uploads/:path*',
            },
            {
                source: '/storage/public/:path*',
                destination: '/:path*',
            },
            {
                source: '/storage/private/homework/:path*',
                destination: '/homework/:path*',
            },
        ];
    },
};

export default nextConfig;
