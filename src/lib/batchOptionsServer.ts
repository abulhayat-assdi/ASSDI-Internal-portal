import type { Prisma } from "@prisma/client";
import { compareBatchNames, effectiveBatchStatus, type BatchOption } from "./batchOptions";

/** Every batch of the course with its real status, in natural name order (Batch 2 before Batch 10). */
export async function loadBatchOptions(tx: Prisma.TransactionClient, courseId: string): Promise<BatchOption[]> {
    const [batches, groups] = await Promise.all([
        tx.batch.findMany({ where: { courseId }, select: { id: true, name: true, status: true } }),
        tx.batchStudent.groupBy({ by: ["batchId", "batchType"], where: { courseId }, _count: { _all: true } }),
    ]);
    const withStudents = new Set(groups.map((g) => g.batchId));
    const withRunning = new Set(groups.filter((g) => g.batchType === "Running").map((g) => g.batchId));
    return batches
        .map((b) => ({
            id: b.id,
            name: b.name,
            status: effectiveBatchStatus({ status: b.status, hasStudents: withStudents.has(b.id), hasRunningStudents: withRunning.has(b.id) }),
        }))
        .sort((a, b) => compareBatchNames(a.name, b.name));
}

/** The course's running batches. */
export async function loadRunningBatches(tx: Prisma.TransactionClient, courseId: string): Promise<{ id: string; name: string }[]> {
    return (await loadBatchOptions(tx, courseId)).filter((b) => b.status === "active").map(({ id, name }) => ({ id, name }));
}
