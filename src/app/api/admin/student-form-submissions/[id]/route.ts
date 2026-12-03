export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isAdmin } from "@/lib/auth";
import { reviewFormSubmission } from "@/lib/studentFormApproval";

// PATCH /api/admin/student-form-submissions/[id]
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(req);
  if (!user || !user.courseId || !isAdmin(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const courseId = user.courseId;

  const { id } = await params;
  const { action, adminNote } = await req.json();

  if (action !== "approve" && action !== "reject") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  try {
    const outcome = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
      reviewFormSubmission(tx, courseId, id, action, adminNote)
    );
    if (!outcome.ok) {
      const status = outcome.error === "Submission not found" ? 404 : 400;
      return NextResponse.json({ error: outcome.error }, { status });
    }
    await outcome.afterCommit?.();
    return NextResponse.json({ success: true, action: action === "approve" ? "approved" : "rejected" });
  } catch (error) {
    console.error("[student-form-submissions PATCH]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
