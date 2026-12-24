import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isTeacherOrAdmin } from "@/lib/auth";
import { isBlockingStatus } from "@/lib/studentAccess";
import { BatchType, CourseStatus, CurrentlyDoing, Prisma, StudentCategory } from "@prisma/client";
import { cleanupBatchLeaveAttachments } from "@/lib/leaveCleanup";
import { purgeBatchHomework, deleteHomeworkFiles, type HomeworkPurgeResult } from "@/lib/homeworkPurge";
import { logHomeworkActivity } from "@/lib/homeworkLog";
import { normalizeCurrentlyDoing } from "@/lib/currentlyDoing";
import { normalizePhone } from "@/lib/studentProfileFields";
import { duplicateRolls } from "@/lib/batchSheet";
import { completionDateForSave } from "@/lib/batchCompletion";
import { propagateStudentIdentity, syncTypingGameRoll } from "@/lib/studentIdentity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

class BatchExistsError extends Error {}

/** Cells pasted from Excel can carry NUL characters, which Postgres refuses to store. */
const withoutNul = (_key: string, value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "") : value);

/** GET /api/batch-info/bulk?batches=A,B,C — fetch students from multiple batches */
export async function GET(req: NextRequest) {
    const user = await getSessionUser(req);
    if (!user || !isTeacherOrAdmin(user) || !user.courseId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const courseId = user.courseId;

    const { searchParams } = new URL(req.url);
    const batchesParam = searchParams.get("batches");

    if (!batchesParam) {
        return NextResponse.json({ error: "batches parameter required" }, { status: 400 });
    }

    const batchNames = batchesParam.split(",").map(b => b.trim()).filter(Boolean);

    const students = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
        tx.batchStudent.findMany({
            where: { courseId, batchName: { in: batchNames } },
        })
    );

    students.sort((a, b) => {
        const batchCompare = a.batchName.localeCompare(b.batchName, undefined, { numeric: true, sensitivity: "base" });
        if (batchCompare !== 0) return batchCompare;
        return a.roll.localeCompare(b.roll, undefined, { numeric: true, sensitivity: "base" });
    });

    return NextResponse.json(students);
}

/**
 * POST /api/batch-info/bulk
 * Upsert all students for a batch and delete removed ones.
 * Body: { batchName, students, batchType, completedAt?, isNew? }
 */
export async function POST(req: NextRequest) {
    try {
        const user = await getSessionUser(req);
        if (!user || !isTeacherOrAdmin(user) || !user.courseId) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }
        const courseId = user.courseId;

        const body = JSON.parse(await req.text(), withoutNul);
        const { students, batchType, completedAt, isNew } = body;
        // Trimmed only for a new batch: an old one must be found by its exact stored name.
        const batchName = isNew && typeof body.batchName === "string" ? body.batchName.trim() : body.batchName;

        if (!batchName || !Array.isArray(students)) {
            return NextResponse.json({ error: "batchName and students are required" }, { status: 400 });
        }

        const mapCurrentlyDoing = (value: string | undefined): CurrentlyDoing | null => {
            const normalized = normalizeCurrentlyDoing(value);
            return normalized ? CurrentlyDoing[normalized] : null;
        };

        const mapCategory = (value: string | undefined): StudentCategory | null => {
            if (value === "Alim") return StudentCategory.Alim;
            if (value === "General") return StudentCategory.General;
            return null;
        };

        const mapCourseStatus = (value: string | undefined, bType: string): CourseStatus => {
            if (value === "Completed") return CourseStatus.Completed;
            if (value === "Incomplete") return CourseStatus.Incomplete;
            if (value === "Expelled") return CourseStatus.Expelled;
            if (value === "Running") return CourseStatus.Running;
            return bType === "Completed" ? CourseStatus.Completed : CourseStatus.Running;
        };

        // Every row needs a roll and a name, and a roll may appear only once.
        const rolls = students.map((s: Record<string, unknown>) => String(s.roll ?? "").trim());
        if (rolls.some((r: string) => !r) || students.some((s: Record<string, unknown>) => !String(s.name ?? "").trim())) {
            return NextResponse.json({ error: "Every row needs a Roll and a Name." }, { status: 400 });
        }
        const dupes = duplicateRolls(rolls);
        if (dupes.length) {
            return NextResponse.json({ error: `Duplicate roll in the sheet: ${dupes.join(", ")}` }, { status: 400 });
        }

        const rollMoves: { userIds: string[]; roll: string }[] = [];
        let homeworkPurge: HomeworkPurgeResult | null = null;

        const requestedCompletedAt = completedAt ? new Date(completedAt) : null;
        const savedAt = new Date();

        await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
            // Saving replaces the batch's whole student list, so typing the
            // name of an existing batch in "Add" would wipe that batch.
            if (isNew) {
                const taken = await tx.batch.findFirst({
                    where: { courseId, name: { equals: batchName, mode: "insensitive" }, students: { some: {} } },
                    select: { name: true },
                });
                if (taken) {
                    throw new BatchExistsError(`"${taken.name}" নামে একটি ব্যাচ আগে থেকেই আছে। অন্য নাম দিন, অথবা ওই ব্যাচের Edit থেকে পরিবর্তন করুন।`);
                }
            }

            // Find or create the Batch record
            let batch = await tx.batch.findUnique({ where: { courseId_name: { courseId, name: batchName } } });
            const expectedStatus = batchType === "Completed" ? "archived" : "active";
            if (!batch) {
                batch = await tx.batch.create({
                    data: {
                        courseId,
                        name: batchName,
                        status: expectedStatus,
                    },
                });
            } else {
                batch = await tx.batch.update({
                    where: { id: batch.id },
                    data: { status: expectedStatus },
                });
            }

            // If batch is set to Completed, trigger automatic cleanup of leave request attachment files
            if (batchType === "Completed") {
                await cleanupBatchLeaveAttachments(tx, courseId, batchName);

                // A finished batch's homework is deleted for good — every
                // submission and every assignment folder — while the students'
                // own records stay. Idempotent, so re-saving a completed batch
                // is harmless.
                homeworkPurge = await purgeBatchHomework(tx, courseId, batchName);
                if (homeworkPurge.submissions > 0 || homeworkPurge.assignments > 0) {
                    await logHomeworkActivity(tx, user, {
                        action: "HOMEWORK_BATCH_PURGED",
                        targetType: "batch",
                        targetId: batch.id,
                        description: `${user.displayName} marked ${batchName} as completed — deleted ${homeworkPurge.assignments} homework folder(s) and ${homeworkPurge.submissions} submission(s)`,
                    });
                }
            }

            // Match every submitted row to a stored student: by its id first
            // (so a corrected roll/name updates that student instead of
            // creating a new one and deleting the old), then by roll.
            const existingRows = await tx.batchStudent.findMany({ where: { courseId, batchName } });
            const byId = new Map(existingRows.map((r) => [r.id, r]));
            const byRoll = new Map(existingRows.map((r) => [r.roll, r]));
            const claimed = new Set<string>();
            const matched: (typeof existingRows[number] | null)[] = students.map((s: Record<string, unknown>) => {
                const id = typeof s.id === "string" ? s.id : "";
                const row = id ? byId.get(id) : undefined;
                if (row && !claimed.has(row.id)) { claimed.add(row.id); return row; }
                return null;
            });
            students.forEach((s: Record<string, unknown>, i: number) => {
                if (matched[i]) return;
                const row = byRoll.get(String(s.roll).trim());
                if (row && !claimed.has(row.id)) { claimed.add(row.id); matched[i] = row; }
            });

            const buildData = (s: Record<string, unknown>, row: typeof existingRows[number] | null) => {
                const data = {
                    batchId: batch!.id,
                    batchName,
                    name: String(s.name).replace(/\s+/g, " ").trim(),
                    phone: normalizePhone(s.phone),
                    address: String(s.address || ""),
                    dob: s.dob ? String(s.dob) : null,
                    educationalDegree: s.educationalDegree ? String(s.educationalDegree) : null,
                    category: mapCategory(s.category as string),
                    bloodGroup: s.bloodGroup ? String(s.bloodGroup) : null,
                    courseStatus: mapCourseStatus(s.courseStatus as string, batchType),
                    currentlyDoing: mapCurrentlyDoing(s.currentlyDoing as string),
                    companyName: String(s.companyName || ""),
                    businessName: String(s.businessName || ""),
                    // Left alone when absent, so a page opened before these
                    // columns existed can't wipe them on save.
                    designation: s.designation === undefined ? undefined : String(s.designation || ""),
                    businessType: s.businessType === undefined ? undefined : String(s.businessType || ""),
                    salary: Number(s.salary) || 0,
                    batchType: batchType === "Completed" ? BatchType.Completed : BatchType.Running,
                    isPublic: (s.isPublic as boolean) ?? true,
                    completedAt: completionDateForSave({
                        batchType, requested: requestedCompletedAt, row, batchRows: existingRows, now: savedAt,
                    }),
                    // Form-collected fields
                    email: s.email ? String(s.email) : null,
                    nidBirthNo: s.nidBirthNo ? String(s.nidBirthNo) : null,
                    fatherName: s.fatherName ? String(s.fatherName) : null,
                    motherName: s.motherName ? String(s.motherName) : null,
                    permanentAddress: s.permanentAddress ? String(s.permanentAddress) : null,
                    guardianName: s.guardianName ? String(s.guardianName) : null,
                    guardianPhone: normalizePhone(s.guardianPhone) || null,
                    guardianEmail: s.guardianEmail ? String(s.guardianEmail).trim().toLowerCase() : null,
                    lastInstitute: s.lastInstitute ? String(s.lastInstitute) : null,
                    latestDegree: s.latestDegree ? String(s.latestDegree) : null,
                    gpaResult: s.gpaResult ? String(s.gpaResult) : null,
                    currentDistrict: s.currentDistrict ? String(s.currentDistrict) : null,
                    homeDistrict: s.homeDistrict ? String(s.homeDistrict) : null,
                    tShirtSize: s.tShirtSize ? String(s.tShirtSize) : null,
                    courseGoal: s.courseGoal ? String(s.courseGoal) : null,
                };
                return data;
            };

            // Students no longer on the sheet leave the batch.
            const removedIds = existingRows.filter((r) => !claimed.has(r.id)).map((r) => r.id);
            if (removedIds.length) {
                await tx.batchStudent.deleteMany({ where: { courseId, id: { in: removedIds } } });
            }

            // Roll changes go through a temporary roll first, so swaps
            // (5↔6) never collide on the unique (batch, roll) key — neither on
            // the student rows nor on the copies in other tables.
            const moving = students
                .map((s: Record<string, unknown>, i: number) => ({ row: matched[i], roll: String(s.roll).trim() }))
                .filter((m: { row: typeof existingRows[number] | null; roll: string }) => m.row && m.row.roll !== m.roll);
            const parkedRoll = new Map<string, string>();
            for (const m of moving) {
                const tmp = `__moving_${m.row!.id}`;
                await tx.batchStudent.update({ where: { id: m.row!.id }, data: { roll: tmp } });
                await propagateStudentIdentity(tx, {
                    courseId, batchName, studentId: m.row!.id, fromRoll: m.row!.roll, toRoll: tmp,
                });
                parkedRoll.set(m.row!.id, tmp);
            }

            const newRows: Prisma.BatchStudentCreateManyInput[] = [];
            for (let i = 0; i < students.length; i++) {
                const s = students[i] as Record<string, unknown>;
                const roll = String(s.roll).trim();
                const row = matched[i];
                const data = buildData(s, row);

                // Stamp the moment access closes (or reopens) so the
                // student and the admin both see when it happened. The
                // block itself is driven by courseStatus — see
                // @/lib/studentAccess.
                const nowBlocked = isBlockingStatus(data.courseStatus);
                const wasBlocked = row ? isBlockingStatus(row.courseStatus) : false;
                const accessBlockedAt = nowBlocked ? (wasBlocked ? row!.accessBlockedAt : new Date()) : null;

                if (!row) {
                    newRows.push({ ...data, courseId, roll, accessBlockedAt });
                    continue;
                }

                await tx.batchStudent.update({ where: { id: row.id }, data: { ...data, roll, accessBlockedAt } });
                const fromRoll = parkedRoll.get(row.id) ?? row.roll;
                const nameChanged = data.name !== row.name;
                const phoneChanged = data.phone !== row.phone;
                if (fromRoll !== roll || nameChanged || phoneChanged) {
                    const userIds = await propagateStudentIdentity(tx, {
                        courseId, batchName, studentId: row.id, fromRoll, toRoll: roll,
                        name: nameChanged ? data.name : undefined,
                        phone: phoneChanged ? data.phone : undefined,
                    });
                    if (row.roll !== roll && userIds.length) rollMoves.push({ userIds, roll });
                }
            }
            if (newRows.length) await tx.batchStudent.createMany({ data: newRows });
        }, { timeout: 120_000, maxWait: 10_000 });

        // Rows are committed: the typing game's copy of moved rolls.
        for (const m of rollMoves) await syncTypingGameRoll(m.userIds, m.roll);

        // Now the uploaded files themselves.
        const purge = homeworkPurge as HomeworkPurgeResult | null;
        if (purge && purge.filePaths.length > 0) {
            await deleteHomeworkFiles(purge.filePaths);
        }

        return NextResponse.json({
            success: true,
            count: students.length,
            homeworkDeleted: purge ? { assignments: purge.assignments, submissions: purge.submissions } : undefined,
        });
    } catch (error) {
        if (error instanceof BatchExistsError) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error("[batch-info/bulk POST]", error);
        // Raw database errors mean nothing to the person saving the sheet.
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
            if (error.code === "P2002") {
                return NextResponse.json({ error: "একই ব্যাচ বা রোল এইমাত্র অন্য জায়গা থেকে সেভ হয়েছে। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।" }, { status: 409 });
            }
            if (error.code === "P2028" || error.code === "P2024") {
                return NextResponse.json({ error: "সার্ভার এখন ব্যস্ত, তাই সেভ হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 503 });
            }
            return NextResponse.json({ error: `ডাটা সেভ করা যায়নি (${error.code})।` }, { status: 500 });
        }
        const message = error instanceof Error ? error.message : "Internal Server Error";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
