type CompletionRow = { batchType: string; completedAt: Date | null };

/**
 * The completion date to store for a student when a batch sheet is saved.
 * Only completing a running batch stamps a new date: editing a batch that is
 * already completed keeps each student's date, and a student added to it
 * gets the batch's own date.
 */
export function completionDateForSave(input: {
    batchType: string;
    /** Date sent with the request ("Complete Batch"). */
    requested: Date | null;
    row: CompletionRow | null;
    batchRows: CompletionRow[];
    now: Date;
}): Date | null {
    const { batchType, requested, row, batchRows, now } = input;
    if (batchType !== "Completed") return null;
    if (requested) return requested;
    if (row?.batchType === "Completed") return row.completedAt;
    const completed = batchRows.filter((r) => r.batchType === "Completed");
    if (!row && completed.length) return completed.find((r) => r.completedAt)?.completedAt ?? null;
    return now;
}
