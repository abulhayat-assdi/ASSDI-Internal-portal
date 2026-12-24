// Helpers for the All Batch Info edit grid ("the Excel sheet"): reading what
// was pasted from Excel/Google Sheets, matching columns by header, and
// cleaning cell values so a paste or an import can't shift or corrupt data.
// Pure and client-safe.

import { normalizeCurrentlyDoing } from "@/lib/currentlyDoing";
import { normalizePhone } from "@/lib/studentProfileFields";

/** Grid column keys, in grid order. */
export const SHEET_COLUMNS = [
    "roll", "name", "phone", "dob", "educationalDegree", "category", "bloodGroup", "address",
    "email", "nidBirthNo", "fatherName", "motherName", "permanentAddress",
    "guardianName", "guardianPhone", "guardianEmail", "lastInstitute", "latestDegree", "gpaResult",
    "currentDistrict", "homeDistrict", "tShirtSize", "courseGoal",
    "courseStatus", "currentlyDoing", "companyName", "designation", "businessName", "businessType", "salary",
] as const;

export type SheetColumn = (typeof SHEET_COLUMNS)[number];

/** Header text shown in the grid and written to the exported sheet. */
export const SHEET_LABELS: Record<SheetColumn, string> = {
    roll: "Roll",
    name: "Name",
    phone: "Phone",
    dob: "Date of Birth",
    educationalDegree: "Educational Degree",
    category: "Category",
    bloodGroup: "Blood Group",
    address: "Address",
    email: "Email",
    nidBirthNo: "NID / Birth No",
    fatherName: "Father Name",
    motherName: "Mother Name",
    permanentAddress: "Permanent Address",
    guardianName: "Guardian Name",
    guardianPhone: "Guardian Phone",
    guardianEmail: "Guardian Email",
    lastInstitute: "Last Institute",
    latestDegree: "Latest Degree",
    gpaResult: "GPA / Result",
    currentDistrict: "Current District",
    homeDistrict: "Home District",
    tShirtSize: "T-Shirt Size",
    courseGoal: "Course Goal",
    courseStatus: "Course Status",
    currentlyDoing: "Currently Doing",
    companyName: "Company Name",
    designation: "Designation",
    businessName: "Business Name",
    businessType: "Business Type",
    salary: "Salary / Income",
};

/** Columns Excel likes to turn into numbers/dates; kept as text on export. */
export const TEXT_COLUMNS: SheetColumn[] = ["roll", "phone", "dob", "nidBirthNo", "guardianPhone", "gpaResult"];

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// Extra spellings seen in older exports, the student form and hand-made sheets.
const ALIASES: Record<string, SheetColumn | "__batch"> = {
    batch: "__batch", batchname: "__batch", batchno: "__batch", ব্যাচ: "__batch",
    roll: "roll", rollno: "roll", rollnumber: "roll", রোল: "roll", রোলনং: "roll", রোলনম্বর: "roll",
    name: "name", studentname: "name", fullname: "name", নাম: "name",
    phone: "phone", mobile: "phone", phoneno: "phone", phonenumber: "phone", mobileno: "phone", contact: "phone", ফোন: "phone", মোবাইল: "phone",
    dob: "dob", dateofbirth: "dob", birthdate: "dob", birthday: "dob", জন্মতারিখ: "dob",
    degree: "educationalDegree", education: "educationalDegree",
    bloodgroup: "bloodGroup", blood: "bloodGroup", ব্লাডগ্রুপ: "bloodGroup", রক্তেরগ্রুপ: "bloodGroup",
    presentaddress: "address", currentaddress: "address", ঠিকানা: "address", বর্তমানঠিকানা: "address",
    emailaddress: "email", mail: "email", ইমেইল: "email",
    nid: "nidBirthNo", nidno: "nidBirthNo", birthno: "nidBirthNo", nidbirthcertificateno: "nidBirthNo", birthcertificate: "nidBirthNo",
    father: "fatherName", fathersname: "fatherName", পিতারনাম: "fatherName",
    mother: "motherName", mothersname: "motherName", মাতারনাম: "motherName",
    স্থায়ীঠিকানা: "permanentAddress",
    guardian: "guardianName", guardianmobile: "guardianPhone",
    institute: "lastInstitute", institution: "lastInstitute",
    gpa: "gpaResult", result: "gpaResult",
    district: "currentDistrict",
    tshirt: "tShirtSize", tshirtsize: "tShirtSize", size: "tShirtSize",
    goal: "courseGoal",
    status: "courseStatus", coursestatus: "courseStatus",
    currently: "currentlyDoing", currentlydoing: "currentlyDoing", occupation: "currentlyDoing",
    company: "companyName",
    পদবি: "designation",
    business: "businessName",
    salary: "salary", income: "salary", salaryincome: "salary",
};

const HEADER_MAP: Record<string, SheetColumn | "__batch"> = (() => {
    const m: Record<string, SheetColumn | "__batch"> = { ...ALIASES };
    for (const key of SHEET_COLUMNS) {
        m[norm(SHEET_LABELS[key])] = key;
        m[norm(key)] = key;
    }
    return m;
})();

export function headerKey(cell: string): SheetColumn | "__batch" | null {
    const n = norm(cell ?? "");
    return n ? HEADER_MAP[n] ?? null : null;
}

/**
 * If `row` looks like a header row (at least two recognised column names, one
 * of them Roll or Name), returns colIndex → key; otherwise null.
 */
export function detectHeader(row: string[]): (SheetColumn | "__batch" | null)[] | null {
    const keys = row.map((c) => headerKey(c));
    const real = keys.filter((k): k is SheetColumn => !!k && k !== "__batch");
    if (real.length < 2) return null;
    if (!real.includes("roll") && !real.includes("name")) return null;
    if (new Set(real).size !== real.length) return null;
    return keys;
}

/**
 * Parses text copied from Excel / Google Sheets (tab separated, or another
 * delimiter for CSV). Handles quoted cells, which Excel uses for any cell that
 * contains a line break, tab or quote — splitting those naively is what used
 * to push values into the wrong rows and columns. Blank lines inside the block
 * are kept so rows stay aligned; the trailing line break Excel adds is dropped.
 */
export function parseDelimited(text: string, delimiter = "\t"): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let i = 0;
    let atCellStart = true;
    let quoted = false;
    const s = text.replace(/\r\n?/g, "\n");

    while (i < s.length) {
        const ch = s[i];
        if (quoted) {
            if (ch === '"') {
                if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
                quoted = false; i++; continue;
            }
            cell += ch; i++; continue;
        }
        if (atCellStart && ch === '"') { quoted = true; atCellStart = false; i++; continue; }
        if (ch === delimiter) { row.push(cell); cell = ""; atCellStart = true; i++; continue; }
        if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; atCellStart = true; i++; continue; }
        cell += ch; atCellStart = false; i++;
    }
    row.push(cell);
    rows.push(row);
    // Drop the empty last line that a trailing newline produces.
    while (rows.length > 1 && rows[rows.length - 1].every((c) => c === "")) rows.pop();
    return rows;
}

const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

function ymd(y: number, m: number, d: number): string | null {
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null; // e.g. 31/02
    return `${y}-${pad(m)}-${pad(d)}`;
}

function fullYear(y: number): number {
    if (y >= 100) return y;
    return y > 30 ? 1900 + y : 2000 + y;
}

/** Excel serial day number → YYYY-MM-DD (1900 date system). */
export function excelSerialToDate(serial: number): string | null {
    if (!Number.isFinite(serial) || serial < 1 || serial > 80000) return null;
    const ms = Math.round((serial - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Normalises a date of birth to YYYY-MM-DD. Accepts ISO dates, day-first
 * dates (dd/mm/yyyy, dd-mm-yy, dd.mm.yyyy — swapped when clearly month-first),
 * "12 May 2001" / "May 12, 2001", and Excel serial numbers. Anything it can't
 * read is returned trimmed, unchanged.
 */
export function normalizeDob(raw: unknown): string {
    if (raw instanceof Date && !isNaN(raw.getTime())) {
        return ymd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate()) ?? "";
    }
    const s = String(raw ?? "").trim();
    if (!s) return "";
    let m: RegExpMatchArray | null;

    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) {
        return ymd(+m[1], +m[2], +m[3]) ?? s;
    }
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
        let d = +m[1], mo = +m[2];
        const y = fullYear(+m[3]);
        if (mo > 12 && d <= 12) [d, mo] = [mo, d];
        return ymd(y, mo, d) ?? s;
    }
    if ((m = s.match(/^(\d{1,2})[\s\-/.]+([A-Za-z]{3,9})[\s\-/.,]+(\d{2}|\d{4})$/))) {
        const mo = MONTHS[m[2].toLowerCase().slice(0, 3)];
        if (mo) return ymd(fullYear(+m[3]), mo, +m[1]) ?? s;
    }
    if ((m = s.match(/^([A-Za-z]{3,9})[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?[\s,\-/.]+(\d{2}|\d{4})$/))) {
        const mo = MONTHS[m[1].toLowerCase().slice(0, 3)];
        if (mo) return ymd(fullYear(+m[3]), mo, +m[2]) ?? s;
    }
    if (/^\d{4,5}(\.\d+)?$/.test(s)) {
        return excelSerialToDate(Number(s)) ?? s;
    }
    return s;
}

const PLACEHOLDERS = new Set(["-", "--", "—", "–", "n/a", "na", "null", "none", "nil"]);

/**
 * Cleans one cell for its column: placeholders ("-", "N/A") become empty,
 * salary loses "৳"/commas, dates and phones are normalised, and the dropdown
 * columns get their canonical spelling.
 */
export function cleanSheetValue(key: SheetColumn, raw: unknown): string {
    const v = String(raw ?? "").replace(/\u00a0/g, " ").trim();
    if (PLACEHOLDERS.has(v.toLowerCase())) return "";
    if (!v) return "";
    switch (key) {
        case "name":
        case "fatherName":
        case "motherName":
        case "guardianName":
            return v.replace(/\s+/g, " ");
        case "phone":
        case "guardianPhone":
            return normalizePhone(v);
        case "dob":
            return normalizeDob(v);
        case "salary": {
            const n = Number(v.replace(/[^\d.]/g, ""));
            return Number.isFinite(n) && n > 0 ? String(n) : "";
        }
        case "category": {
            const c = v.toLowerCase();
            if (c === "alim") return "Alim";
            if (c === "general") return "General";
            return v;
        }
        case "courseStatus": {
            const c = v.toLowerCase();
            for (const s of ["Running", "Completed", "Incomplete", "Expelled"]) if (c === s.toLowerCase()) return s;
            return v;
        }
        case "currentlyDoing":
            return normalizeCurrentlyDoing(v) || v;
        case "bloodGroup": {
            const b = v.toUpperCase().replace(/\s+/g, "").replace(/\(?\+VE\)?|POSITIVE|POS$/, "+").replace(/\(?-VE\)?|NEGATIVE|NEG$/, "-");
            return b;
        }
        case "tShirtSize":
            return v.toUpperCase();
        case "email":
        case "guardianEmail":
            return v.toLowerCase();
        default:
            return v;
    }
}

export type SheetRecord = Partial<Record<SheetColumn, string>> & { batch?: string };

/**
 * Turns a 2-D block (pasted, CSV or an Excel sheet) into records by finding a
 * header row in the first rows. Returns null when no header row is found.
 */
export function recordsFromTable(table: string[][], maxHeaderScan = 30): { records: SheetRecord[]; columns: SheetColumn[]; batchNames: string[] } | null {
    for (let h = 0; h < Math.min(table.length, maxHeaderScan); h++) {
        const header = detectHeader(table[h]);
        if (!header) continue;
        const records: SheetRecord[] = [];
        const batchNames = new Set<string>();
        for (const row of table.slice(h + 1)) {
            if (row.every((c) => String(c ?? "").trim() === "")) continue;
            const rec: SheetRecord = {};
            header.forEach((key, i) => {
                if (!key) return;
                if (key === "__batch") {
                    const b = String(row[i] ?? "").trim();
                    if (b) { batchNames.add(b); rec.batch = b; }
                    return;
                }
                rec[key] = cleanSheetValue(key, row[i]);
            });
            if (rec.roll || rec.name) records.push(rec);
        }
        const columns = header.filter((k): k is SheetColumn => !!k && k !== "__batch");
        return { records, columns, batchNames: Array.from(batchNames) };
    }
    return null;
}

/** Excel cell value (exceljs) → text, keeping long numbers whole and dates as YYYY-MM-DD. */
export function excelCellToText(value: unknown, key: SheetColumn | "__batch" | null): string {
    if (value == null) return "";
    if (value instanceof Date) return normalizeDob(value);
    if (typeof value === "number") {
        if (key === "dob") return excelSerialToDate(value) ?? String(value);
        return Number.isInteger(value) ? value.toLocaleString("fullwide", { useGrouping: false }) : String(value);
    }
    if (typeof value === "object") {
        const o = value as { text?: unknown; result?: unknown; richText?: { text: string }[] };
        if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("");
        if (o.result !== undefined) return excelCellToText(o.result, key);
        if (o.text !== undefined) return String(o.text);
    }
    return String(value);
}

/** Rolls that appear more than once (trimmed, case-insensitive). */
export function duplicateRolls(rolls: string[]): string[] {
    const seen = new Map<string, number>();
    for (const r of rolls) {
        const k = r.trim().toLowerCase();
        if (!k) continue;
        seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    return rolls.filter((r, i) => (seen.get(r.trim().toLowerCase()) ?? 0) > 1 && rolls.findIndex((x) => x.trim().toLowerCase() === r.trim().toLowerCase()) === i);
}

export type GridRow = Record<string, string>;

const rollKey = (r: unknown) => String(r ?? "").trim().toLowerCase();

/**
 * Grid rows carry the database id of the student they were loaded from
 * (`__id`), so a corrected roll or name updates that student. When a paste
 * rewrites the Roll column of some rows, the ids of those rows are matched
 * again by roll — otherwise pasting a re-ordered list would hand one
 * student's record (attendance, login, results) to another. A pasted row
 * whose roll matches no original student keeps its id only if no other row
 * holds it.
 */
export function relinkRowIds(
    rows: GridRow[],
    touched: Set<number>,
    originals: Record<string, { roll: string }>,
): GridRow[] {
    const idByRoll = new Map<string, string>();
    for (const [id, o] of Object.entries(originals)) idByRoll.set(rollKey(o.roll), id);

    const next = rows.map((r) => ({ ...r }));
    const held = new Set<string>();
    next.forEach((r, i) => {
        if (!touched.has(i) && r.__id) held.add(r.__id);
    });

    const pending: number[] = [];
    for (const i of Array.from(touched).sort((a, b) => a - b)) {
        const r = next[i];
        if (!r) continue;
        const id = rollKey(r.roll) ? idByRoll.get(rollKey(r.roll)) : undefined;
        if (id && !held.has(id)) {
            r.__id = id;
            held.add(id);
        } else {
            pending.push(i);
        }
    }
    for (const i of pending) {
        const r = next[i];
        if (r.__id && !held.has(r.__id) && rollKey(r.roll)) held.add(r.__id);
        else r.__id = "";
    }
    return next;
}
