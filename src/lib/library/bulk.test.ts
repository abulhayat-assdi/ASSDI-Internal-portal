import { describe, expect, it } from "vitest";
import { BULK_COLUMNS, BULK_SAMPLE_ROWS, bookKey, mapHeaders, rowsFromSheet, validateBulkRows } from "./bulk";

describe("mapHeaders", () => {
    it("reads the sample file's own headers", () => {
        const { map, missing } = mapHeaders(BULK_COLUMNS.map((c) => c.header));
        expect(missing).toEqual([]);
        expect([...map.values()]).toEqual(["title", "author", "category", "copies", "description"]);
    });

    it("accepts other spellings and Bangla headers, ignores unknown columns", () => {
        const { map, missing } = mapHeaders(["  BOOK NAME ", "লেখক", "Qty", "Shelf"]);
        expect(missing).toEqual([]);
        expect(map.get("  BOOK NAME ")).toBe("title");
        expect(map.get("লেখক")).toBe("author");
        expect(map.get("Qty")).toBe("copies");
        expect(map.has("Shelf")).toBe(false);
    });

    it("reports missing required columns", () => {
        expect(mapHeaders(["Title", "Author"]).missing).toEqual(["copies"]);
        expect(mapHeaders(["কপি"]).missing).toEqual(["title"]);
    });
});

describe("validateBulkRows", () => {
    it("accepts the sample rows", () => {
        const { map } = mapHeaders(Object.keys(BULK_SAMPLE_ROWS[0]));
        const { rows, errors } = validateBulkRows(rowsFromSheet(BULK_SAMPLE_ROWS, map));
        expect(errors).toEqual([]);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({ line: 2, title: "Atomic Habits", copies: 3 });
    });

    it("skips blank rows and reports bad ones with their line number", () => {
        const { rows, errors } = validateBulkRows([
            { line: 2, title: "Good", copies: "2" },
            { line: 3, title: "", author: "", copies: "" },
            { line: 4, title: "", copies: 1 },
            { line: 5, title: "Zero", copies: 0 },
            { line: 6, title: "Half", copies: "1.5" },
            { line: 7, title: "Words", copies: "two" },
        ]);
        expect(rows.map((r) => r.title)).toEqual(["Good"]);
        expect(errors.map((e) => e.line)).toEqual([4, 5, 6, 7]);
    });

    it("reads Bangla digits and tidies spaces", () => {
        const { rows } = validateBulkRows([{ title: "  বই   এক ", author: " লেখক ", copies: "১২" }]);
        expect(rows[0]).toMatchObject({ title: "বই এক", author: "লেখক", copies: 12 });
    });

    it("merges the same book repeated in the file (case and spacing ignored)", () => {
        const { rows } = validateBulkRows([
            { title: "Atomic Habits", author: "James Clear", copies: 2 },
            { title: "atomic  habits", author: "JAMES CLEAR", copies: 3, category: "Self-help" },
            { title: "Atomic Habits", author: "Someone Else", copies: 1 },
        ]);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({ copies: 5, category: "Self-help" });
    });
});

describe("bookKey", () => {
    it("treats a missing author as empty", () => {
        expect(bookKey("Book", null)).toBe(bookKey(" book ", ""));
        expect(bookKey("Book", "A")).not.toBe(bookKey("Book", ""));
    });
});
