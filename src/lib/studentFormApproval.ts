// Approving / rejecting batch-form submissions — shared by the single and the
// bulk ("Approve all") admin routes.

import type { Prisma } from "@prisma/client";
import { applyStudentChanges } from "@/lib/studentIdentity";

type Tx = Prisma.TransactionClient;

export type FormAction = "approve" | "reject";

export interface FormReviewOutcome {
    ok: boolean;
    error?: string;
    afterCommit?: () => Promise<void>;
}

/**
 * Applies one submission. On approve, the filled-in values are copied onto the
 * student's batch record (blank answers leave the stored value alone). The
 * roster name is kept: students correct their name from their profile.
 */
export async function reviewFormSubmission(
    tx: Tx,
    courseId: string,
    id: string,
    action: FormAction,
    adminNote?: string | null,
): Promise<FormReviewOutcome> {
    const sub = await tx.studentFormSubmission.findFirst({ where: { id, courseId } });
    if (!sub) return { ok: false, error: "Submission not found" };
    if (action === "approve" && sub.status === "approved") {
        return { ok: false, error: "Already approved" };
    }

    let afterCommit: (() => Promise<void>) | undefined;
    if (action === "approve") {
        const student = await tx.batchStudent.findUnique({
            where: { courseId_batchName_roll: { courseId, batchName: sub.batchName, roll: sub.roll } },
            select: { id: true },
        });
        if (!student) return { ok: false, error: `Roll ${sub.roll} is no longer in ${sub.batchName}` };

        const values: Record<string, string> = {
            phone: sub.phone,
            dob: sub.dob,
            bloodGroup: sub.bloodGroup,
            address: sub.presentAddress,
            educationalDegree: sub.latestDegree,
            email: sub.email,
            nidBirthNo: sub.nidBirthNo,
            fatherName: sub.fatherName,
            motherName: sub.motherName,
            permanentAddress: sub.permanentAddress,
            guardianName: sub.guardianName,
            guardianPhone: sub.guardianPhone,
            guardianEmail: sub.guardianEmail,
            lastInstitute: sub.lastInstitute,
            latestDegree: sub.latestDegree,
            gpaResult: sub.gpaResult,
            currentDistrict: sub.currentDistrict,
            homeDistrict: sub.homeDistrict,
            tShirtSize: sub.tShirtSize,
            courseGoal: sub.courseGoal,
            category: sub.category,
        };
        const changes = Object.fromEntries(Object.entries(values).filter(([, v]) => v && v.trim() !== ""));
        const applied = await applyStudentChanges(tx, { courseId, studentId: student.id, changes });
        afterCommit = applied.afterCommit;
    }

    await tx.studentFormSubmission.update({
        where: { id: sub.id },
        data: {
            status: action === "approve" ? "approved" : "rejected",
            reviewedAt: new Date(),
            adminNote: adminNote?.trim() || null,
        },
    });
    return { ok: true, afterCommit };
}
