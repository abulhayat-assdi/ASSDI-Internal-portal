/**
 * Book library — bulk import (Excel/CSV), pure rules shared by the admin page
 * (preview) and the API (which re-checks everything before saving).
 *
 * A row whose title + author already exists adds its copies to that book
 * rather than creating a second one. Rows repeating the same book inside the
 * file are merged first.
 */

import { MAX_COPIES } from "./rules";

export const BULK_MAX_ROWS = 1000;

export type BulkField = "title" | "author" | "category" | "copies" | "description";

/** Column headers in the sample file, in order. */
export const BULK_COLUMNS: { field: BulkField; header: string; required: boolean; note: string }[] = [
    { field: "title", header: "Title", required: true, note: "বইয়ের নাম (আবশ্যক)" },
    { field: "author", header: "Author", required: false, note: "লেখকের নাম (ঐচ্ছিক)" },
    { field: "category", header: "Category", required: false, note: "ক্যাটাগরি, যেমন Sales, Self-help (ঐচ্ছিক)" },
    { field: "copies", header: "Copies", required: true, note: `কত কপি (১ থেকে ${MAX_COPIES}, আবশ্যক)` },
    { field: "description", header: "Description", required: false, note: "ছোট বিবরণ (ঐচ্ছিক)" },
];

export const BULK_SAMPLE_ROWS: Record<string, string | number>[] = [
    { Title: "Atomic Habits", Author: "James Clear", Category: "Self-help", Copies: 3, Description: "ছোট অভ্যাস বদলে বড় পরিবর্তন" },
    { Title: "The Psychology of Selling", Author: "Brian Tracy", Category: "Sales", Copies: 2, Description: "" },
    { Title: "প্যারাডক্সিক্যাল সাজিদ", Author: "আরিফ আজাদ", Category: "ইসলামিক", Copies: 5, Description: "" },
];

/** Header spellings we accept (case/space-insensitive), English and Bangla. */
const HEADER_ALIASES: Record<BulkField, string[]> = {
    title: ["title", "book", "bookname", "booktitle", "name", "বইয়েরনাম", "বইএরনাম", "বইয়েরনাম", "নাম", "বই"],
    author: ["author", "writer", "লেখক", "লেখকেরনাম"],
    category: ["category", "type", "genre", "ক্যাটাগরি", "বিভাগ", "ধরন"],
    copies: ["copies", "copy", "quantity", "qty", "stock", "totalcopies", "কপি", "কপিসংখ্যা", "পরিমাণ", "সংখ্যা", "স্টক"],
    description: ["description", "details", "note", "notes", "বিবরণ", "নোট"],
};

function headerKey(h: string): string {
    return h.normalize("NFC").toLowerCase().replace(/[\s_\-.*()]/g, "");
}

/** Which field each header of the file maps to (unknown headers are ignored). */
export function mapHeaders(headers: string[]): { map: Map<string, BulkField>; missing: BulkField[] } {
    const map = new Map<string, BulkField>();
    const used = new Set<BulkField>();
    for (const h of headers) {
        const key = headerKey(String(h ?? ""));
        if (!key) continue;
        for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [BulkField, string[]][]) {
            if (!used.has(field) && aliases.some((a) => headerKey(a) === key)) {
                map.set(h, field);
                used.add(field);
                break;
            }
        }
    }
    const missing = BULK_COLUMNS.filter((c) => c.required && !used.has(c.field)).map((c) => c.field);
    return { map, missing };
}

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
function toAsciiDigits(s: string): string {
    return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

function text(value: unknown, max: number): string {
    if (value === null || value === undefined) return "";
    return String(value).replace(/\s+/g, " ").trim().slice(0, max);
}

export interface BulkRowInput {
    title?: unknown;
    author?: unknown;
    category?: unknown;
    copies?: unknown;
    description?: unknown;
}

export interface BulkRow {
    /** 1-based line in the spreadsheet (header is line 1); 0 when unknown. */
    line: number;
    title: string;
    author: string;
    category: string;
    description: string;
    copies: number;
}

export interface BulkRowError {
    line: number;
    title: string;
    error: string;
}

/** Same book = same title and author, ignoring case and extra spaces. */
export function bookKey(title: string, author: string | null | undefined): string {
    const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    return `${norm(title)}\u0000${norm(author ?? "")}`;
}

/** Turns spreadsheet rows (objects keyed by the file's headers) into field rows. */
export function rowsFromSheet(records: Record<string, unknown>[], map: Map<string, BulkField>): (BulkRowInput & { line: number })[] {
    return records.map((record, i) => {
        const row: BulkRowInput & { line: number } = { line: i + 2 };
        for (const [header, field] of map) row[field] = record[header];
        return row;
    });
}

/**
 * Validates rows and merges repeats of the same book inside the file.
 * Fully blank rows are skipped silently.
 */
export function validateBulkRows(input: (BulkRowInput & { line?: number })[]): { rows: BulkRow[]; errors: BulkRowError[] } {
    const errors: BulkRowError[] = [];
    const merged = new Map<string, BulkRow>();

    input.forEach((raw, index) => {
        const line = typeof raw.line === "number" ? raw.line : index + 2;
        const title = text(raw.title, 200);
        const author = text(raw.author, 200);
        const category = text(raw.category, 100);
        const description = text(raw.description, 2000);
        const copiesText = toAsciiDigits(text(raw.copies, 20));

        if (!title && !author && !category && !description && !copiesText) return;
        if (!title) {
            errors.push({ line, title: "", error: "বইয়ের নাম (Title) নেই।" });
            return;
        }
        const copies = Number(copiesText);
        if (!copiesText || !Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
            errors.push({ line, title, error: `কপি সংখ্যা (Copies) ১ থেকে ${MAX_COPIES}-এর মধ্যে একটা পূর্ণসংখ্যা হতে হবে।` });
            return;
        }

        const key = bookKey(title, author);
        const existing = merged.get(key);
        if (existing) {
            existing.copies += copies;
            if (!existing.category && category) existing.category = category;
            if (!existing.description && description) existing.description = description;
            if (existing.copies > MAX_COPIES) {
                errors.push({ line, title, error: `একই বইয়ের মোট কপি ${MAX_COPIES}-এর বেশি হয়ে যাচ্ছে।` });
                merged.delete(key);
            }
            return;
        }
        merged.set(key, { line, title, author, category, description, copies });
    });

    return { rows: [...merged.values()], errors };
}
