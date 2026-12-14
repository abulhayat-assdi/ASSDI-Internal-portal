import { NextRequest, NextResponse } from "next/server";
import { ensureDefaultCategories } from "@/lib/noticeBoard/server/categories";
import { errorResponse, inCourse, readJson, requireBoardSession } from "@/lib/noticeBoard/server/http";
import { toCategoryDTO } from "@/lib/noticeBoard/server/mappers";
import { categorySchema, parseBody } from "@/lib/noticeBoard/server/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET ?all=1 (include archived) */
export async function GET(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "view");
        const all = req.nextUrl.searchParams.get("all") === "1";
        const categories = await inCourse(user.courseId, async (tx) => {
            await ensureDefaultCategories(tx, user.courseId);
            return tx.noticeCategory.findMany({
                where: { courseId: user.courseId, ...(all ? {} : { archived: false }) },
                orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
            });
        });
        return NextResponse.json({ categories: categories.map(toCategoryDTO) });
    } catch (error) {
        return errorResponse(error, "list categories");
    }
}

export async function POST(req: NextRequest) {
    try {
        const user = await requireBoardSession(req, "manage");
        const body = parseBody(categorySchema, await readJson(req));
        const category = await inCourse(user.courseId, async (tx) => {
            await ensureDefaultCategories(tx, user.courseId);
            const last = await tx.noticeCategory.aggregate({ where: { courseId: user.courseId }, _max: { sortOrder: true } });
            return tx.noticeCategory.create({
                data: {
                    courseId: user.courseId,
                    name: body.name,
                    color: body.color,
                    icon: body.icon,
                    kind: body.kind ?? "event",
                    isMeeting: body.kind === "meeting",
                    sortOrder: (last._max.sortOrder ?? 0) + 10,
                },
            });
        });
        return NextResponse.json({ category: toCategoryDTO(category) }, { status: 201 });
    } catch (error) {
        return errorResponse(error, "create category");
    }
}
