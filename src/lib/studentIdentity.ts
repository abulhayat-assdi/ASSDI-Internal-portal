// One place that changes a student's identity — name, roll, phone — and
// carries the change into every table that copied it.
//
// Many tables keep their own copy of the student's name and roll (attendance,
// homework, leave, results, quizzes, library …) so their lists read without
// joins. When a correction is approved, or an admin edits All Batch Info, the
// copies are rewritten here so the student shows up correctly everywhere and
// rows keyed by (batch, roll) stay linked to the right person.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { coerceStudentChanges } from "@/lib/studentProfileFields";

type Tx = Prisma.TransactionClient;

export interface IdentityChange {
    courseId: string;
    batchName: string;
    /** BatchStudent.id */
    studentId: string;
    fromRoll: string;
    /** Same as fromRoll when the roll isn't changing. */
    toRoll: string;
    /** New name, when it changed. */
    name?: string;
    /** New phone, when it changed. */
    phone?: string;
}

export class RollClashError extends Error {
    constructor(public batchName: string, public roll: string) {
        super(`Roll ${roll} already belongs to another student in ${batchName}.`);
    }
}

/**
 * Rewrites the copied name/roll/phone of one student across the portal.
 * Callers update the BatchStudent row itself; this handles everything else.
 * Returns the ids of the student's login accounts (for post-commit syncs).
 */
export async function propagateStudentIdentity(tx: Tx, c: IdentityChange): Promise<string[]> {
    const { courseId, batchName, studentId, fromRoll, toRoll, name, phone } = c;
    const rollChanged = fromRoll !== toRoll;
    if (!rollChanged && name === undefined && phone === undefined) return [];

    const users = await tx.user.findMany({
        where: { courseId, role: "student", studentBatchName: batchName, studentRoll: fromRoll },
        select: { id: true },
    });
    const userIds = users.map((u) => u.id);

    // Rows keyed by (batch, roll): { roll field, name field } per table.
    const nameRoll = <N extends string, R extends string>(nameKey: N, rollKey: R) => {
        const d: Record<string, string> = {};
        if (name !== undefined) d[nameKey] = name;
        if (rollChanged) d[rollKey] = toRoll;
        return d;
    };
    const has = (d: Record<string, string>) => Object.keys(d).length > 0;

    if (userIds.length) {
        const d: Record<string, string> = {};
        if (name !== undefined) d.displayName = name;
        if (rollChanged) d.studentRoll = toRoll;
        if (has(d)) await tx.user.updateMany({ where: { id: { in: userIds } }, data: d });
    }

    const byStudentRow = nameRoll("studentName", "roll");
    if (has(byStudentRow)) {
        await tx.attendanceRecord.updateMany({ where: { courseId, studentId }, data: byStudentRow });
        await tx.attendanceCorrectionRequest.updateMany({ where: { courseId, studentId }, data: byStudentRow });
    }

    const incubation = nameRoll("name", "roll");
    if (has(incubation)) {
        await tx.incubationMember.updateMany({ where: { courseId, studentId }, data: incubation });
    }

    // Tables that store studentName / studentRoll / studentBatchName.
    const std = nameRoll("studentName", "studentRoll");
    if (has(std)) {
        const where = { courseId, studentBatchName: batchName, studentRoll: fromRoll };
        await tx.homeworkSubmission.updateMany({ where, data: std });
        await tx.contactMessage.updateMany({ where, data: std });
        await tx.chatThread.updateMany({ where, data: std });
        await tx.examResult.updateMany({ where, data: std });
        await tx.libraryLoan.updateMany({ where, data: std });
        await tx.typingExamAttempt.updateMany({ where, data: std });
        await tx.typingExamSession.updateMany({ where, data: std });
        await tx.quizAttempt.updateMany({ where, data: std });
        await tx.studentUpdateRequest.updateMany({ where, data: std });
        await tx.feedback.updateMany({ where: { courseId, batchName, studentRoll: fromRoll }, data: std });

        const leave: Record<string, string> = { ...std };
        if (phone !== undefined) leave.studentPhone = phone;
        await tx.studentLeaveRequest.updateMany({ where, data: leave });
    } else if (phone !== undefined) {
        await tx.studentLeaveRequest.updateMany({
            where: { courseId, studentBatchName: batchName, studentRoll: fromRoll },
            data: { studentPhone: phone },
        });
    }

    const rec = nameRoll("name", "roll");
    if (has(rec)) {
        await tx.studentExamBatchRecord.updateMany({ where: { courseId, batchName, roll: fromRoll }, data: rec });
        await tx.studentFormSubmission.updateMany({ where: { courseId, batchName, roll: fromRoll }, data: rec });
    }

    // Competitions are only safe to match by roll when they belong to this batch.
    const comp = nameRoll("studentName", "rollNumber");
    if (has(comp)) {
        await tx.competitionSubmission.updateMany({
            where: { courseId, rollNumber: fromRoll, competition: { batchName } },
            data: comp,
        });
    }
    const proc = nameRoll("memberName", "memberRoll");
    if (has(proc)) {
        await tx.competitionProcurement.updateMany({
            where: { courseId, memberRoll: fromRoll, competition: { batchName } },
            data: proc,
        });
    }

    // Rows keyed by the login account.
    if (name !== undefined && userIds.length) {
        await tx.fieldTrack.updateMany({ where: { courseId, userId: { in: userIds } }, data: { userName: name } });
        await tx.incubationFieldSession.updateMany({ where: { courseId, userId: { in: userIds } }, data: { userName: name } });
        await tx.deployment.updateMany({ where: { courseId, userId: { in: userIds } }, data: { displayName: name } });
    }

    return userIds;
}

/**
 * After commit: the typing game keeps its own copy of the roll. Its name
 * re-syncs from the roster each time the student opens it, the roll doesn't.
 * Best effort — the typing game schema may not exist in every environment.
 */
export async function syncTypingGameRoll(userIds: string[], toRoll: string): Promise<void> {
    for (const id of userIds) {
        try {
            await prisma.$executeRawUnsafe(
                `UPDATE typing_game.batch_members SET roll_number = $1 WHERE user_id::text = $2 AND is_active`,
                toRoll,
                id,
            );
        } catch (err) {
            console.warn("[studentIdentity] typing game roll sync skipped:", (err as Error).message);
            return;
        }
    }
}

export interface ApplyResult {
    /** Post-commit work: typing game roll sync. */
    afterCommit: () => Promise<void>;
}

/**
 * Applies a set of field changes to one BatchStudent row (admin edit or an
 * approved correction) and propagates identity fields. `changes` is loose JSON;
 * it is coerced to column types here. Pass `roll` to move the student to a new
 * roll (admin only). `confirmName` stamps the English-name confirmation.
 */
export async function applyStudentChanges(
    tx: Tx,
    opts: {
        courseId: string;
        studentId: string;
        changes: Record<string, unknown>;
        roll?: string;
        confirmName?: boolean;
    },
): Promise<ApplyResult> {
    const student = await tx.batchStudent.findFirst({ where: { id: opts.studentId, courseId: opts.courseId } });
    if (!student) throw new Error("Student not found");

    const data = coerceStudentChanges(opts.changes) as Prisma.BatchStudentUpdateInput & Record<string, unknown>;
    const toRoll = opts.roll !== undefined ? String(opts.roll).trim() : student.roll;
    if (!toRoll) throw new Error("Roll cannot be empty");

    if (toRoll !== student.roll) {
        const clash = await tx.batchStudent.findUnique({
            where: { courseId_batchName_roll: { courseId: opts.courseId, batchName: student.batchName, roll: toRoll } },
            select: { id: true },
        });
        if (clash) throw new RollClashError(student.batchName, toRoll);
        data.roll = toRoll;
    }
    if (opts.confirmName) data.nameConfirmedAt = new Date();

    await tx.batchStudent.update({ where: { id: student.id }, data });

    const nameChanged = typeof data.name === "string" && data.name !== student.name;
    const phoneChanged = typeof data.phone === "string" && data.phone !== student.phone;
    const userIds = await propagateStudentIdentity(tx, {
        courseId: opts.courseId,
        batchName: student.batchName,
        studentId: student.id,
        fromRoll: student.roll,
        toRoll,
        name: nameChanged ? (data.name as string) : undefined,
        phone: phoneChanged ? (data.phone as string) : undefined,
    });

    return {
        afterCommit: async () => {
            if (toRoll !== student.roll && userIds.length) await syncTypingGameRoll(userIds, toRoll);
        },
    };
}
