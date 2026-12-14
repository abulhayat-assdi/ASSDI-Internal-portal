import { NextRequest, NextResponse } from "next/server";
import { badRequest } from "@/lib/noticeBoard/server/errors";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { parseBody, reorderSchema } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST { ids } — new order (sortOrder 10, 20, …). Ids not listed keep their place after these. */
export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const { ids } = parseBody(reorderSchema, await readJson(req));
        const unique = [...new Set(ids)];
        await inCourse(user.courseId, async (tx) => {
            const found = await tx.noticeCategory.count({ where: { courseId: user.courseId, id: { in: unique } } });
            if (found !== unique.length) throw badRequest("একটি ক্যাটাগরি পাওয়া যায়নি।");
            for (let i = 0; i < unique.length; i++) {
                await tx.noticeCategory.update({ where: { id: unique[i] }, data: { sortOrder: (i + 1) * 10 } });
            }
        });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorResponse(error, "reorder categories");
    }
}
