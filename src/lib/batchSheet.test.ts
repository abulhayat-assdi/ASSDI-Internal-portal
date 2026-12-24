import { describe, it, expect } from "vitest";
import {
    parseDelimited,
    detectHeader,
    cleanSheetValue,
    normalizeDob,
    excelSerialToDate,
    recordsFromTable,
    relinkRowIds,
    duplicateRolls,
    excelCellToText,
} from "./batchSheet";

describe("parseDelimited", () => {
    it("splits tabs and lines, dropping Excel's trailing newline", () => {
        expect(parseDelimited("1\tAli\n2\tBaki\n")).toEqual([["1", "Ali"], ["2", "Baki"]]);
    });

    it("keeps a quoted cell with a line break in one cell", () => {
        const text = '1\t"House 5,\nRoad 3"\t017\n2\tDhaka\t018\n';
        expect(parseDelimited(text)).toEqual([
            ["1", "House 5,\nRoad 3", "017"],
            ["2", "Dhaka", "018"],
        ]);
    });

    it("unescapes doubled quotes and keeps tabs inside quotes", () => {
        expect(parseDelimited('"say ""hi""\tthere"\tx')).toEqual([['say "hi"\tthere', "x"]]);
    });

    it("keeps blank lines in the middle so rows stay aligned", () => {
        expect(parseDelimited("1\n\n3")).toEqual([["1"], [""], ["3"]]);
    });

    it("handles CRLF and CSV", () => {
        expect(parseDelimited('a,"b,c"\r\nd,e\r\n', ",")).toEqual([["a", "b,c"], ["d", "e"]]);
    });
});

describe("detectHeader", () => {
    it("maps the exported header, ignoring Batch", () => {
        expect(detectHeader(["Batch", "Roll", "Name", "Phone", "Date of Birth"])).toEqual([
            "__batch", "roll", "name", "phone", "dob",
        ]);
    });

    it("accepts other spellings", () => {
        expect(detectHeader(["Roll No", "Student Name", "Mobile", "Status", "Currently"])).toEqual([
            "roll", "name", "phone", "courseStatus", "currentlyDoing",
        ]);
    });

    it("does not treat data rows as a header", () => {
        expect(detectHeader(["12", "Abdullah", "01711111111"])).toBeNull();
    });
});

describe("normalizeDob", () => {
    it.each([
        ["2001-05-12", "2001-05-12"],
        ["2001/5/2", "2001-05-02"],
        ["12/05/2001", "2001-05-12"],
        ["12-05-01", "2001-05-12"],
        ["5/25/2001", "2001-05-25"], // month-first, swapped because 25 > 12
        ["12 May 2001", "2001-05-12"],
        ["12-Sep-1999", "1999-09-12"],
        ["May 12, 2001", "2001-05-12"],
        ["36993", "2001-04-12"], // Excel serial
        ["31/02/2001", "31/02/2001"], // impossible date stays as typed
        ["unknown", "unknown"],
        ["", ""],
    ])("%s → %s", (input, out) => {
        expect(normalizeDob(input)).toBe(out);
    });

    it("converts Excel serials", () => {
        expect(excelSerialToDate(45000)).toBe("2023-03-15");
        expect(excelSerialToDate(36892)).toBe("2001-01-01");
        expect(excelSerialToDate(0)).toBeNull();
    });
});

describe("cleanSheetValue", () => {
    it("drops placeholder dashes", () => {
        expect(cleanSheetValue("email", "-")).toBe("");
        expect(cleanSheetValue("fatherName", "N/A")).toBe("");
    });

    it("restores the leading zero Excel strips from phones", () => {
        expect(cleanSheetValue("phone", "1712345678")).toBe("01712345678");
        expect(cleanSheetValue("guardianPhone", "017-1234 5678")).toBe("01712345678");
        expect(cleanSheetValue("phone", "+8801712345678")).toBe("+8801712345678");
    });

    it("reads exported salaries", () => {
        expect(cleanSheetValue("salary", "৳ 25,000")).toBe("25000");
    });

    it("canonicalises dropdown values", () => {
        expect(cleanSheetValue("category", "alim")).toBe("Alim");
        expect(cleanSheetValue("courseStatus", "completed")).toBe("Completed");
        expect(cleanSheetValue("currentlyDoing", "Studying Further")).toBe("StudyingFurther");
        expect(cleanSheetValue("currentlyDoing", "Unemployed")).toBe("Unemployed");
        expect(cleanSheetValue("currentlyDoing", "বেকার আছি")).toBe("Unemployed");
        expect(cleanSheetValue("currentlyDoing", "অন্যান্য")).toBe("Other");
        expect(cleanSheetValue("bloodGroup", "b +ve")).toBe("B+");
        expect(cleanSheetValue("bloodGroup", "O Negative")).toBe("O-");
    });
});

describe("recordsFromTable", () => {
    it("finds the header below a summary block and maps by name", () => {
        const table = [
            ["Overview Summary", ""],
            ["Metric", "Value"],
            [],
            ["Batch", "Roll", "Name", "Phone", "Salary"],
            ["B-1", "1", "Ali", "1711111111", "৳ 10,000"],
            ["", "", "", "", ""],
            ["B-1", "2", "Baki", "-", "-"],
        ];
        const r = recordsFromTable(table)!;
        expect(r.batchNames).toEqual(["B-1"]);
        expect(r.records).toEqual([
            { batch: "B-1", roll: "1", name: "Ali", phone: "01711111111", salary: "10000" },
            { batch: "B-1", roll: "2", name: "Baki", phone: "", salary: "" },
        ]);
    });
});

describe("excelCellToText", () => {
    it("keeps long numbers whole and converts date serials only for DOB", () => {
        expect(excelCellToText(19901234567890, "nidBirthNo")).toBe("19901234567890");
        expect(excelCellToText(36993, "dob")).toBe("2001-04-12");
        expect(excelCellToText(new Date(Date.UTC(2001, 4, 12)), "dob")).toBe("2001-05-12");
        expect(excelCellToText({ richText: [{ text: "A" }, { text: "li" }] }, "name")).toBe("Ali");
        expect(excelCellToText({ formula: "x", result: 5 }, "roll")).toBe("5");
    });
});

describe("relinkRowIds", () => {
    const originals = { A: { roll: "1" }, B: { roll: "2" }, C: { roll: "3" } };

    it("re-links ids by roll after a re-ordered paste", () => {
        const rows = [
            { __id: "A", roll: "2", name: "Baki" },
            { __id: "B", roll: "1", name: "Ali" },
            { __id: "C", roll: "3", name: "Chan" },
        ];
        const out = relinkRowIds(rows, new Set([0, 1]), originals);
        expect(out.map((r) => r.__id)).toEqual(["B", "A", "C"]);
    });

    it("keeps the id for a genuine roll change when nobody else holds it", () => {
        const rows = [
            { __id: "A", roll: "10", name: "Ali" },
            { __id: "B", roll: "2", name: "Baki" },
        ];
        const out = relinkRowIds(rows, new Set([0]), originals);
        expect(out[0].__id).toBe("A");
    });

    it("clears an id another row now holds", () => {
        const rows = [
            { __id: "A", roll: "9", name: "X" },
            { __id: "", roll: "1", name: "Ali" },
        ];
        const out = relinkRowIds(rows, new Set([0, 1]), originals);
        expect(out[1].__id).toBe("A");
        expect(out[0].__id).toBe("");
    });
});

describe("duplicateRolls", () => {
    it("reports each duplicate once", () => {
        expect(duplicateRolls(["1", "2", " 1", "3", "2"])).toEqual(["1", "2"]);
    });
});
