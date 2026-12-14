import { NextRequest, NextResponse } from "next/server";
import { notFound } from "@/lib/noticeBoard/server/errors";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { toCategoryDTO } from "@/lib/noticeBoard/server/mappers";
import { categoryPatchSchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH name/color/icon/kind/archived. Categories are never deleted (events reference them). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { id } = await params;
        const body = parseBody(categoryPatchSchema, await readJson(req));
        const category = await inCourse(user.courseId, async (tx) => {
            const existing = await tx.noticeCategory.findFirst({ where: { id, courseId: user.courseId } });
            if (!existing) throw notFound("ক্যাটাগরি পাওয়া যায়নি।");
            return tx.noticeCategory.update({
                where: { id },
                data: {
                    ...(body.name !== undefined ? { name: body.name } : {}),
                    ...(body.color !== undefined ? { color: body.color } : {}),
                    ...(body.icon !== undefined ? { icon: body.icon } : {}),
                    ...(body.kind !== undefined ? { kind: body.kind, isMeeting: body.kind === "meeting" } : {}),
                    ...(body.archived !== undefined ? { archived: body.archived } : {}),
                },
            });
        });
        return NextResponse.json({ category: toCategoryDTO(category) });
    } catch (error) {
        return errorResponse(error, "update category");
    }
}
