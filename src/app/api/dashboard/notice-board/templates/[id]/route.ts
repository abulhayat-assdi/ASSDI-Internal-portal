import { NextRequest, NextResponse } from "next/server";
import { notFound } from "@/lib/noticeBoard/server/errors";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { toTemplateDTO } from "@/lib/noticeBoard/server/mappers";
import { parseBody, templatePatchSchema } from "@/lib/noticeBoard/server/schemas";
import { validateSteps } from "@/lib/noticeBoard/server/templates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(templatePatchSchema, await readJson(req));
        const template = await inCourse(user.courseId, async (tx) => {
            const existing = await tx.batchTimelineTemplate.findFirst({ where: { id, courseId: user.courseId } });
            if (!existing) throw notFound("টেমপ্লেটটি পাওয়া যায়নি।");
            const steps = body.steps ? await validateSteps(tx, user.courseId, body.steps) : undefined;
            return tx.batchTimelineTemplate.update({
                where: { id },
                data: { ...(body.name !== undefined ? { name: body.name } : {}), ...(steps ? { steps: steps as object[] } : {}) },
            });
        });
        return NextResponse.json({ template: toTemplateDTO(template) });
    } catch (error) {
        return errorResponse(error, "update template");
    }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        await inCourse(user.courseId, async (tx) => {
            const { count } = await tx.batchTimelineTemplate.deleteMany({ where: { id, courseId: user.courseId } });
            if (count === 0) throw notFound("টেমপ্লেটটি পাওয়া যায়নি।");
        });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorResponse(error, "delete template");
    }
}
