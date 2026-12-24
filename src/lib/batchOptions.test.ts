import { describe, expect, it } from "vitest";
import { effectiveBatchStatus, pickableBatchNames, runningBatchNames, splitBatchNames } from "./batchOptions";

describe("effectiveBatchStatus", () => {
    const status = (s: string, hasStudents: boolean, hasRunningStudents: boolean) =>
        effectiveBatchStatus({ status: s, hasStudents, hasRunningStudents });
    it("needs both the batch and its students to be running", () => {
        expect(status("active", true, true)).toBe("active");
        expect(status("active", true, false)).toBe("archived");
        expect(status("archived", true, true)).toBe("archived");
    });
    it("treats a new batch without students as running", () => {
        expect(status("active", false, false)).toBe("active");
    });
});

describe("batch lists", () => {
    it("lists running batches in natural order", () => {
        expect(runningBatchNames([
            { id: "1", name: "Batch_10", status: "active" },
            { id: "2", name: "Batch_2", status: "active" },
            { id: "3", name: "Batch_1", status: "archived" },
        ])).toEqual(["Batch_2", "Batch_10"]);
    });
    it("keeps a finished batch the record already has, but not the 'all' value", () => {
        expect(pickableBatchNames(["Batch_9", "Batch_10"], ["Batch_3", "all", "", "Batch_9"])).toEqual(["Batch_3", "Batch_9", "Batch_10"]);
    });
    it("puts running first and finished newest first, losing none", () => {
        expect(splitBatchNames(["Batch_1", "Batch_10", "Batch_2", "Batch_9"], ["Batch_9", "Batch_10"])).toEqual({
            running: ["Batch_9", "Batch_10"],
            finished: ["Batch_2", "Batch_1"],
        });
    });
});
