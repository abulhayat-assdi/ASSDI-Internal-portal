import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdmin, isTeacherOrAdmin } from "@/lib/auth";
import { batchDateToUtc, type BatchDateRecord } from "@/lib/batchDates";
import { withCourseContext } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const batchDatesSelect = { name: true, startDate: true, endDate: true } as const;

function serializeBatchDates(batch: { name: string; startDate: Date | null; endDate: Date | null }): BatchDateRecord {
    return {
        name: batch.name,
        startDate: batch.startDate?.toISOString().slice(0, 10) ?? null,
        endDate: batch.endDate?.toISOString().slice(0, 10) ?? null,
    };
}

const calendarDate = z.iso.date().refine(date => !date.startsWith("0000-"));
const editDatesSchema = z.object({
    batchName: z.string().min(1),
    startDate: calendarDate.nullable(),
    endDate: calendarDate.nullable(),
});

export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user?.courseId || !isTeacherOrAdmin(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { courseId } = user;

    try {
        const batches = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.batch.findMany({ where: { courseId }, select: batchDatesSelect })
        );
        return NextResponse.json(batches.map(serializeBatchDates));
    } catch (error) {
        console.error("Failed to load batch dates:", error);
        return NextResponse.json({ error: "Could not load batch dates." }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user?.courseId || !isAdmin(user)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { courseId } = user;

    const parsed = editDatesSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json({ error: "Enter valid batch dates." }, { status: 400 });
    }
    const { batchName, startDate, endDate } = parsed.data;
    if (startDate && endDate && endDate < startDate) {
        return NextResponse.json({ error: "Batch End Date must be on or after Batch Started Date." }, { status: 400 });
    }

    try {
        const result = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
            tx.batch.updateMany({
                where: { courseId, name: batchName },
                data: {
                    startDate: startDate ? batchDateToUtc(startDate) : null,
                    endDate: endDate ? batchDateToUtc(endDate) : null,
                },
            })
        );
        if (!result.count) {
            return NextResponse.json({ error: "Batch not found." }, { status: 404 });
        }
        return NextResponse.json({ name: batchName, startDate, endDate } satisfies BatchDateRecord);
    } catch (error) {
        console.error("Failed to save batch dates:", error);
        return NextResponse.json({ error: "Could not save batch dates." }, { status: 500 });
    }
}
