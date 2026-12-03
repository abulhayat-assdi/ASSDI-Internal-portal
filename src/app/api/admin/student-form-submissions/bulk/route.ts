export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isAdmin } from "@/lib/auth";
import { reviewFormSubmission } from "@/lib/studentFormApproval";

/**
 * POST /api/admin/student-form-submissions/bulk
 * Body: { action: "approve"|"reject", ids?: string[], batchName?: string, adminNote? }
 * With `batchName` and no ids, every pending submission of that batch is
 * reviewed ("Approve all"). Each submission is applied in its own
 * transaction, so one bad row doesn't stop the rest.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || !user.courseId || !isAdmin(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const courseId = user.courseId;

  let body: { action?: string; ids?: string[]; batchName?: string; adminNote?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const action = body.action;
  if (action !== "approve" && action !== "reject") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  let ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map(String))) : [];
  if (!ids.length && body.batchName) {
    const pending = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
      tx.studentFormSubmission.findMany({
        where: { courseId, batchName: body.batchName, status: "pending" },
        select: { id: true },
      })
    );
    ids = pending.map((p) => p.id);
  }
  if (!ids.length) return NextResponse.json({ success: true, done: 0, failed: 0, results: [] });

  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const id of ids) {
    try {
      const outcome = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        reviewFormSubmission(tx, courseId, id, action, body.adminNote)
      );
      if (outcome.ok) await outcome.afterCommit?.();
      results.push({ id, ok: outcome.ok, error: outcome.error });
    } catch (error) {
      console.error("[student-form-submissions bulk]", id, error);
      results.push({ id, ok: false, error: "Failed to apply" });
    }
  }

  const done = results.filter((r) => r.ok).length;
  return NextResponse.json({ success: true, done, failed: ids.length - done, results });
}
