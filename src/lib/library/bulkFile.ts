/**
 * Excel/CSV side of the library bulk import: building the sample file and
 * reading an uploaded one. Kept apart from bulk.ts so the page loads xlsx
 * only when someone actually downloads or uploads a file (dynamic import).
 */
import * as XLSX from "xlsx";
import {
    BULK_COLUMNS,
    BULK_MAX_ROWS,
    BULK_SAMPLE_ROWS,
    mapHeaders,
    rowsFromSheet,
    validateBulkRows,
    type BulkRow,
    type BulkRowError,
} from "./bulk";

const FIELD_HEADER = Object.fromEntries(BULK_COLUMNS.map((c) => [c.field, c.header]));

function sampleSheet() {
    const sheet = XLSX.utils.json_to_sheet(BULK_SAMPLE_ROWS, { header: BULK_COLUMNS.map((c) => c.header) });
    sheet["!cols"] = [{ wch: 34 }, { wch: 22 }, { wch: 16 }, { wch: 9 }, { wch: 40 }];
    return sheet;
}

/** The sample .xlsx: "Books" (headers + example rows) and an instructions sheet. */
export function sampleWorkbookBytes(): ArrayBuffer {
    const help = XLSX.utils.aoa_to_sheet([
        ["কলাম", "কী লিখবেন"],
        ...BULK_COLUMNS.map((c) => [c.header, c.note]),
        [],
        ["নিয়ম", ""],
        ["১", "প্রথম শিটের প্রথম সারিতে কলামের নামগুলো থাকবে, তার নিচে প্রতি সারিতে একটা বই।"],
        ["২", "Title আর Copies অবশ্যই দিতে হবে; বাকিগুলো ফাঁকা রাখা যাবে।"],
        ["৩", "একই নাম ও লেখকের বই লাইব্রেরিতে আগে থেকে থাকলে নতুন বই হবে না — ফাইলের কপি সংখ্যা আগের মোটের সাথে যোগ হবে।"],
        ["৪", `একবারে সর্বোচ্চ ${BULK_MAX_ROWS}টি সারি। কভার ছবি পরে প্রতিটা বইয়ের "এডিট" থেকে দেওয়া যাবে।`],
        ["৫", "নমুনার সারিগুলো মুছে নিজের বইগুলো লিখুন, তারপর .xlsx বা .csv হিসেবে সেভ করে আপলোড করুন।"],
    ]);
    help["!cols"] = [{ wch: 14 }, { wch: 90 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sampleSheet(), "Books");
    XLSX.utils.book_append_sheet(wb, help, "নির্দেশনা");
    return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

/** The sample .csv, with a BOM so Excel shows Bangla correctly. */
export function sampleCsvText(): string {
    return "﻿" + XLSX.utils.sheet_to_csv(sampleSheet());
}

export interface ParsedSpreadsheet {
    rows: BulkRow[];
    errors: BulkRowError[];
}

/**
 * Reads the first sheet of an uploaded file. CSV arrives as text (decoded as
 * UTF-8 by the browser, so Bangla survives); Excel as bytes.
 * Throws an Error with a message for the person when the file can't be used.
 */
export function parseSpreadsheet(input: { csvText: string } | { bytes: ArrayBuffer }): ParsedSpreadsheet {
    const wb =
        "csvText" in input
            ? XLSX.read(input.csvText.replace(/^﻿/, ""), { type: "string" })
            : XLSX.read(input.bytes, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error("ফাইলে কোনো শিট পাওয়া যায়নি।");

    const headerRow = (XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false })[0] ?? []).map((h) =>
        String(h ?? "")
    );
    const { map, missing } = mapHeaders(headerRow);
    if (missing.length) {
        throw new Error(
            `ফাইলে ${missing.map((f) => `"${FIELD_HEADER[f]}"`).join(" ও ")} কলাম পাওয়া যায়নি। নমুনা ফাইলের মতো প্রথম সারিতে কলামের নাম দিন।`
        );
    }
    const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false, blankrows: true });
    if (records.length > BULK_MAX_ROWS) throw new Error(`একবারে সর্বোচ্চ ${BULK_MAX_ROWS}টি সারি আপলোড করা যাবে।`);
    const result = validateBulkRows(rowsFromSheet(records, map));
    if (!result.rows.length && !result.errors.length) throw new Error("ফাইলে কোনো বই পাওয়া যায়নি।");
    return result;
}
