import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { BatchStudent } from "@/services/batchInfoService";
import { STUDENTS_SHEET, SUMMARY_SHEET, addBatchInfoSheets, summarizeBatches } from "./batchInfoExport";
import { SHEET_COLUMNS, detectHeader, excelCellToText, recordsFromTable } from "./batchSheet";

const students: BatchStudent[] = [
    { batchName: "Batch 10", roll: "2", name: "Karim", batchType: "Running", courseStatus: "Running" },
    { batchName: "Batch 2", roll: "10", name: "Rahim", batchType: "Completed", courseStatus: "Completed", currentlyDoing: "Job", salary: 15000, phone: "01700000000", dob: "2001-05-12", nidBirthNo: "19901234567890123", address: "House 1\nDhaka" },
    { batchName: "Batch 2", roll: "9", name: "Salam", batchType: "Completed", courseStatus: "Expelled", currentlyDoing: "Business", salary: 5000 },
];
const dates = new Map([
    ["Batch 2", { startDate: "2026-01-20", endDate: "2026-06-30" }],
    ["Batch 10", { startDate: "2026-07-01", endDate: null }],
    ["Batch 11", { startDate: null, endDate: null }],
]);

async function build(batch?: string) {
    const workbook = new ExcelJS.Workbook();
    addBatchInfoSheets(workbook, {
        courseName: "Sales", generatedOn: "2026-12-23", datesByBatch: dates, single: !!batch,
        batchNames: batch ? [batch] : [...dates.keys()],
        students: batch ? students.filter((s) => s.batchName === batch) : students,
    });
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
    return reopened;
}

/** Reads a workbook the way the page's Import button does. */
function importBack(workbook: ExcelJS.Workbook) {
    for (const sheet of workbook.worksheets) {
        const raw: unknown[][] = [];
        sheet.eachRow({ includeEmpty: true }, (row, n) => { raw[n - 1] = (row.values as unknown[]).slice(1); });
        for (let i = 0; i < raw.length; i++) raw[i] ??= [];
        const header = raw.slice(0, 30).map((r) => detectHeader(Array.from(r, (v) => excelCellToText(v, null)))).find(Boolean);
        if (!header) continue;
        return { sheet: sheet.name, parsed: recordsFromTable(raw.map((r) => header.map((key, i) => excelCellToText(r[i], key))))! };
    }
    return null;
}

describe("batch info Excel export", () => {
    it("summarises each batch, including ones without students", () => {
        const rows = summarizeBatches([...dates.keys()], students, dates);
        expect(rows.map((r) => [r.name, r.status, r.total])).toEqual([["Batch 2", "Completed", 2], ["Batch 10", "Running", 1], ["Batch 11", "", 0]]);
        expect(rows[0]).toMatchObject({ completed: 1, expelled: 1, running: 0, job: 1, business: 1, income: 20000 });
        expect(rows[1].running).toBe(1);
    });

    it("lists every batch with real Excel dates, borders and a total row", async () => {
        const workbook = await build();
        expect(workbook.worksheets.map((s) => s.name)).toEqual([SUMMARY_SHEET, STUDENTS_SHEET]);
        const sheet = workbook.getWorksheet(SUMMARY_SHEET)!;
        expect(sheet.getCell("C4").value).toBe("Batch Started Date");
        expect(sheet.getCell("A5").value).toBe("Batch 2");
        expect(sheet.getCell("C5").value).toEqual(new Date("2026-01-20T00:00:00Z"));
        expect(sheet.getCell("D5").value).toEqual(new Date("2026-06-30T00:00:00Z"));
        expect(sheet.getCell("C5").numFmt).toBe("dd mmm yyyy");
        expect(sheet.getCell("D6").value).toBe("—");
        expect(sheet.getCell("F5").value).toBe(0);
        expect(sheet.getCell("A5").border.left?.style).toBe("thin");
        expect(sheet.getCell("A4").font.bold).toBe(true);
        expect([sheet.getCell("A8").value, sheet.getCell("E8").value, sheet.getCell("M8").value]).toEqual(["Total", 3, 20000]);
    });

    it("gives a single batch its own report with dates on both sheets", async () => {
        const workbook = await build("Batch 2");
        const card = new Map<unknown, unknown>();
        workbook.getWorksheet(SUMMARY_SHEET)!.eachRow((row) => card.set(row.getCell(1).value, row.getCell(2).value));
        expect(card.get("Batch Started Date")).toEqual(new Date("2026-01-20T00:00:00Z"));
        expect(card.get("Batch End Date")).toEqual(new Date("2026-06-30T00:00:00Z"));
        expect(card.get("Total Student Admitted")).toBe(2);
        expect(workbook.getWorksheet(STUDENTS_SHEET)!.getCell("A2").value).toContain("20 Jan 2026");
    });

    it.each([[undefined, 3], ["Batch 2", 2]])("can be imported back unchanged (%s)", async (batch, count) => {
        const result = importBack(await build(batch))!;
        expect(result.sheet).toBe(STUDENTS_SHEET);
        expect(result.parsed.columns).toEqual([...SHEET_COLUMNS]);
        expect(result.parsed.records).toHaveLength(count);
        expect(result.parsed.records.find((r) => r.name === "Rahim")).toMatchObject({
            batch: "Batch 2", roll: "10", phone: "01700000000", dob: "2001-05-12", nidBirthNo: "19901234567890123",
            address: "House 1\nDhaka", salary: "15000", courseStatus: "Completed", currentlyDoing: "Job",
        });
    });
});
