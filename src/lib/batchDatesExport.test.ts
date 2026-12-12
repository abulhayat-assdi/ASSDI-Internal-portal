import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { addBatchDatesSheet } from "./batchDatesExport";

describe("batch dates Excel export", () => {
    it.each([["Batch 13"], ["Batch 13", "Batch 14"]])(
        "writes the requested batch dates as real Excel dates (%o)",
        async (...batchNames) => {
            const workbook = new ExcelJS.Workbook();
            workbook.addWorksheet("Students");
            const dates = new Map([
                ["Batch 13", { startDate: "2026-01-20", endDate: "2026-06-30" }],
                ["Batch 14", { startDate: "2026-07-01", endDate: null }],
            ]);
            addBatchDatesSheet(workbook, batchNames, dates);

            const reopened = new ExcelJS.Workbook();
            await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
            expect(reopened.worksheets[0].name).toBe("Students");
            const sheet = reopened.getWorksheet("Batch Dates")!;
            expect(sheet.getRow(1).values).toEqual([, "Batch", "Batch Started Date", "Batch End Date"]);
            expect(sheet.actualRowCount).toBe(batchNames.length + 1);
            expect(sheet.getCell("A2").value).toBe("Batch 13");
            expect(sheet.getCell("B2").value).toEqual(new Date("2026-01-20T00:00:00Z"));
            expect(sheet.getCell("C2").value).toEqual(new Date("2026-06-30T00:00:00Z"));
            expect(sheet.getCell("B2").numFmt).toBe("dd mmm yyyy");
            if (batchNames.length === 2) {
                expect(sheet.getCell("A3").value).toBe("Batch 14");
                expect(sheet.getCell("C3").value).toBeNull();
            }
        },
    );
});
