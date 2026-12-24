import { describe, expect, it } from "vitest";
import { completionDateForSave } from "./batchCompletion";

const old = new Date("2026-11-21T11:41:22Z");
const now = new Date("2026-12-24T07:00:00Z");
const done = { batchType: "Completed", completedAt: old };
const undated = { batchType: "Completed", completedAt: null };
const running = { batchType: "Running", completedAt: null };
const save = (o: Partial<Parameters<typeof completionDateForSave>[0]>) =>
    completionDateForSave({ batchType: "Completed", requested: null, row: null, batchRows: [], now, ...o });

describe("completionDateForSave", () => {
    it("keeps the date when a completed batch is edited", () => {
        expect(save({ row: done, batchRows: [done] })).toBe(old);
        expect(save({ row: undated, batchRows: [undated, done] })).toBeNull();
    });
    it("gives a student added to a completed batch the batch's date", () => {
        expect(save({ batchRows: [undated, done] })).toBe(old);
        expect(save({ batchRows: [undated] })).toBeNull();
    });
    it("stamps a batch that is being completed or newly added as completed", () => {
        expect(save({ row: running, batchRows: [running] })).toBe(now);
        expect(save({ batchRows: [] })).toBe(now);
        expect(save({ row: running, batchRows: [running], requested: old })).toBe(old);
    });
    it("has no date while the batch is running", () => {
        expect(save({ batchType: "Running", row: done, batchRows: [done] })).toBeNull();
    });
});
