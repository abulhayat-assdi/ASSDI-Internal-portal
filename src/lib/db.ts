import { PrismaClient, Prisma } from '@prisma/client';

declare global {
  var _prisma: PrismaClient | undefined; // eslint-disable-line no-var
}

function createPrismaClient(): PrismaClient {
  // The explicit type argument matters: without it TypeScript compares two full
  // copies of every model's types, which pushes `next build` past its 2GB heap.
  return new PrismaClient<Prisma.PrismaClientOptions>({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });
}

/**
 * Build-safe Prisma singleton.
 * - Uses globalThis in development to survive hot-reloads without exhausting connections.
 * - In production, creates a single instance per process.
 * - During Next.js build time, DATABASE_URL may be a dummy value — that's fine because
 *   PrismaClient is only *connected* when the first query runs, not on instantiation.
 */
export const prisma: PrismaClient =
  globalThis._prisma ?? (globalThis._prisma = createPrismaClient());

// ============================================================
// Multi-tenant (Course) Row-Level Security context
// ============================================================
//
// Every course-scoped table has a Postgres RLS policy keyed off two
// session variables: app.current_course_id and app.is_super_admin
// (see prisma/migrations/20260912171615_enable_row_level_security).
// A query run without this context set returns zero rows (fail-closed) —
// so any code path that reads/writes course-scoped tables MUST go through
// withCourseContext. The bare `prisma` export above should only be used
// for tables with no course_id column (e.g. CvTemplate) or through this
// wrapper's `tx`.

export interface CourseContext {
  /** null when isSuperAdmin is true, or before a user is tied to a course */
  courseId: string | null;
  isSuperAdmin: boolean;
}

/**
 * Prisma waits only 2 s for a free connection by default. In a busy moment
 * that failed the session check too, which looks like being logged out
 * ("Unauthorized", "Forbidden"). Queueing a little longer is better than failing.
 */
const TX_DEFAULTS = { maxWait: 10_000, timeout: 15_000 };

export async function withCourseContext<T>(
  ctx: CourseContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeout?: number; maxWait?: number }
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // One statement: this runs before every course-scoped query in the portal.
    await tx.$executeRaw`SELECT set_config('app.is_super_admin', ${ctx.isSuperAdmin ? 'true' : 'false'}, true), set_config('app.current_course_id', ${ctx.courseId ?? ''}, true)`;
    return fn(tx);
  }, { ...TX_DEFAULTS, ...options });
}
