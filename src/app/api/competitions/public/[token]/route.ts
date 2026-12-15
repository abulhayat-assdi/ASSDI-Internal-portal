import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { isFeatureEnabled } from "@/lib/features";
import { buildPublicCompetitionReport } from "@/lib/competitionPublic";

export const dynamic = "force-dynamic";

// Shared results, no login: whoever has the link's token sees the summary.
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const notFound = () =>
    NextResponse.json(
      { error: "Report not found, or the link has been turned off." },
      { status: 404 },
    );
  try {
    const { token } = await context.params;
    const courseId = req.headers.get("x-course-id");
    if (!courseId || !/^[a-f0-9]{64}$/.test(token)) return notFound();

    const report = await withCourseContext(
      { courseId, isSuperAdmin: false },
      async (tx) => {
        const course = await tx.course.findUnique({
          where: { id: courseId },
          select: { settings: true },
        });
        if (!isFeatureEnabled(course?.settings, "competitions")) return null;
        const competition = await tx.competition.findFirst({
          where: { courseId, kind: "form", publicToken: token },
          include: { submissions: true },
        });
        if (!competition) return null;
        const groups =
          competition.publicShowNames && competition.batchName
            ? await tx.competitionGroup.findMany({
                where: { courseId, batchName: competition.batchName },
                select: { id: true, groupName: true, members: true },
              })
            : [];
        return buildPublicCompetitionReport(competition, groups);
      },
    );
    if (!report) return notFound();
    return NextResponse.json(report, {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch (error) {
    console.error("Failed to load public competition report:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
