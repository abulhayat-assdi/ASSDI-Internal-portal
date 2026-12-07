import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseSpreadsheet, sampleCsvText, sampleWorkbookBytes } from "./bulkFile";

describe("sample files round-trip through the importer", () => {
    it("reads back the sample .xlsx, Bangla included", () => {
        const { rows, errors } = parseSpreadsheet({ bytes: sampleWorkbookBytes() });
        expect(errors).toEqual([]);
        expect(rows.map((r) => [r.title, r.copies])).toEqual([
            ["Atomic Habits", 3],
            ["The Psychology of Selling", 2],
            ["প্যারাডক্সিক্যাল সাজিদ", 5],
        ]);
        expect(rows[2].author).toBe("আরিফ আজাদ");
    });

    it("reads back the sample .csv (with its BOM)", () => {
        const csv = sampleCsvText();
        expect(csv.startsWith("﻿")).toBe(true);
        const { rows } = parseSpreadsheet({ csvText: csv });
        expect(rows).toHaveLength(3);
        expect(rows[2].category).toBe("ইসলামিক");
    });
});

describe("parseSpreadsheet", () => {
    it("keeps spreadsheet line numbers across blank rows", () => {
        const csv = "Title,Copies\nA,1\n,\nB,x\n";
        const { rows, errors } = parseSpreadsheet({ csvText: csv });
        expect(rows.map((r) => r.line)).toEqual([2]);
        expect(errors).toEqual([expect.objectContaining({ line: 4, title: "B" })]);
    });

    it("explains a missing required column", () => {
        expect(() => parseSpreadsheet({ csvText: "Name,Writer\nA,B\n" })).toThrow(/Copies/);
    });

    it("rejects a file with headers only", () => {
        expect(() => parseSpreadsheet({ csvText: "Title,Copies\n" })).toThrow(/কোনো বই/);
    });

    it("reads numeric cells from a real workbook", () => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["বইয়ের নাম", "কপি"], ["X", 4]]), "S");
        const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
        expect(parseSpreadsheet({ bytes }).rows[0]).toMatchObject({ title: "X", copies: 4 });
    });
});
