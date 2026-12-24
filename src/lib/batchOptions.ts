/**
 * Which batches a dropdown offers.
 *
 * Anything that creates or assigns something (homework, quiz, notice, ...)
 * offers running batches only, plus whatever the record being edited already
 * has. Reports and records still offer every batch, running ones first.
 */
export interface BatchOption {
    id: string;
    name: string;
    status: "active" | "archived";
}

export const compareBatchNames = (a: string, b: string): number =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** Batches are marked finished in two places; either one being "finished" counts. */
export function effectiveBatchStatus(batch: { status: string; hasStudents: boolean; hasRunningStudents: boolean }): BatchOption["status"] {
    if (batch.status !== "active") return "archived";
    // No students yet: a batch that is still being set up.
    return !batch.hasStudents || batch.hasRunningStudents ? "active" : "archived";
}

export const runningBatchNames = (batches: BatchOption[]): string[] =>
    batches.filter((b) => b.status === "active").map((b) => b.name).sort(compareBatchNames);

/** Running batches plus the ones already chosen, so editing an old record never loses its batch. */
export function pickableBatchNames(running: string[], selected: (string | null | undefined)[]): string[] {
    const kept = selected.filter((n): n is string => !!n && n !== "all");
    return [...new Set([...running, ...kept])].sort(compareBatchNames);
}

/** Splits names for a grouped dropdown: running in order, finished newest first. */
export function splitBatchNames(names: string[], running: string[]): { running: string[]; finished: string[] } {
    const live = new Set(running);
    const sorted = [...new Set(names)].sort(compareBatchNames);
    return {
        running: sorted.filter((n) => live.has(n)),
        finished: sorted.filter((n) => !live.has(n)).reverse(),
    };
}
