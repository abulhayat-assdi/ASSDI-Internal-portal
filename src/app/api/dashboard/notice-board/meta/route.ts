import { NextRequest, NextResponse } from "next/server";
import { canManageNoticeBoard } from "@/lib/noticeBoard/access";
import { ensureDefaultCategories } from "@/lib/noticeBoard/server/categories";
import { errorResponse, inCourse, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { toCategoryDTO } from "@/lib/noticeBoard/server/mappers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET — { canManage, categories (active), batches, me } */
export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const { categories, batches } = await inCourse(user.courseId, async (tx) => {
            await ensureDefaultCategories(tx, user.courseId);
            const [categories, batches] = await Promise.all([
                tx.noticeCategory.findMany({ where: { courseId: user.courseId, archived: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
                tx.batch.findMany({ where: { courseId: user.courseId }, select: { id: true, name: true, status: true } }),
            ]);
            return { categories, batches };
        });
        batches.sort(
            (a, b) =>
                Number(a.status !== "active") - Number(b.status !== "active") ||
                a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
        );
        return NextResponse.json({
            canManage: canManageNoticeBoard(user),
            categories: categories.map(toCategoryDTO),
            batches: batches.map((b) => ({ id: b.id, name: b.name, status: String(b.status) })),
            me: { id: user.id },
        });
    } catch (error) {
        return errorResponse(error, "meta");
    }
}
