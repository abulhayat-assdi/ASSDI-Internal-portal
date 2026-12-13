import { NextRequest, NextResponse } from "next/server";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { toTemplateDTO } from "@/lib/noticeBoard/server/mappers";
import { parseBody, templateSchema } from "@/lib/noticeBoard/server/schemas";
import { validateSteps } from "@/lib/noticeBoard/server/templates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const rows = await inCourse(user.courseId, (tx) =>
            tx.batchTimelineTemplate.findMany({ where: { courseId: user.courseId }, orderBy: { name: "asc" } }),
        );
        return NextResponse.json({ templates: rows.map(toTemplateDTO) });
    } catch (error) {
        return errorResponse(error, "list templates");
    }
}

export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const body = parseBody(templateSchema, await readJson(req));
        const template = await inCourse(user.courseId, async (tx) => {
            const steps = await validateSteps(tx, user.courseId, body.steps);
            return tx.batchTimelineTemplate.create({ data: { courseId: user.courseId, name: body.name, steps: steps as object[] } });
        });
        return NextResponse.json({ template: toTemplateDTO(template) }, { status: 201 });
    } catch (error) {
        return errorResponse(error, "create template");
    }
}
