import { describe, expect, it } from "vitest";
import { countClasses } from "./classCounts";

const batches = [{ id: "b14", name: "Batch_14" }, { id: "b9", name: "Batch_9" }];
const log = (batchId: string, subjectName: string, topic: string) => ({ batchId, subjectName, topic });

describe("countClasses", () => {
    it("counts each entry once, per batch and subject, most classes first", () => {
        const [b9, b14] = countClasses(batches, [
            log("b14", "Sales", "Intro"),
            log("b14", "AI", "Prompting"),
            log("b14", "AI ", "prompting "),
            log("b14", "AI", "Agents"),
            log("b9", "Sales", "Closing"),
            log("finished", "Sales", "Old"),
        ]);
        expect(b14).toEqual({
            batchName: "Batch_14",
            totalClasses: 4,
            subjects: [
                { subjectName: "AI", classCount: 3, topics: [{ topic: "Prompting", classCount: 2 }, { topic: "Agents", classCount: 1 }] },
                { subjectName: "Sales", classCount: 1, topics: [{ topic: "Intro", classCount: 1 }] },
            ],
        });
        expect(b9).toMatchObject({ batchName: "Batch_9", totalClasses: 1 });
    });

    it("keeps a batch that has no classes yet", () => {
        expect(countClasses([batches[0]], [])).toEqual([{ batchName: "Batch_14", totalClasses: 0, subjects: [] }]);
    });
});
