// All Batch Info — the .xlsx downloaded for one batch or for every batch.
//
// Sheet 1 "Summary": every batch with its dates and results (or, for a single
// batch, that batch's report card).
// Sheet 2 "Students": the full student list.
//
// The file can be edited in Excel and imported back into the batch grid. The
// importer takes the first sheet with a Roll/Name header row, so Summary must
// not get "Roll" or "Name" headings, and Students must keep its column labels.

import type { Workbook, Worksheet } from "exceljs";
import { BATCH_END_DATE_LABEL, BATCH_START_DATE_LABEL, batchDateToUtc, type BatchDates } from "@/lib/batchDates";
import { SHEET_COLUMNS, SHEET_LABELS, TEXT_COLUMNS, normalizeDob, type SheetColumn } from "@/lib/batchSheet";
import { currentlyDoingLabel, normalizeCurrentlyDoing } from "@/lib/currentlyDoing";
import {
    BAND_FILL, HEAD_COLOR, INFO_FILL, TITLE_COLOR, TOTAL_FILL, WHITE,
    box, formatReportDate, frozenView, medium, solid, styleHeading,
} from "@/lib/excelReportStyle";
import type { BatchStudent } from "@/services/batchInfoService";

export const SUMMARY_SHEET = "Summary";
export const STUDENTS_SHEET = "Students";
const DATE_FORMAT = "dd mmm yyyy";
const MONEY_FORMAT = '"৳" #,##0';
const FONT = "Calibri";
const NOT_SET = "—";

export interface BatchSummary extends BatchDates {
    name: string;
    /** Empty when the batch has no students yet. */
    status: "Running" | "Completed" | "";
    total: number;
    running: number;
    completed: number;
    incomplete: number;
    expelled: number;
    job: number;
    business: number;
    furtherStudy: number;
    unemployed: number;
    other: number;
    income: number;
}

export interface BatchExportInput {
    courseName: string;
    /** YYYY-MM-DD */
    generatedOn: string;
    batchNames: string[];
    students: BatchStudent[];
    datesByBatch: ReadonlyMap<string, BatchDates>;
    /** One batch gets a report card instead of the all-batches table. */
    single: boolean;
}

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** One row per batch, in batch order. */
export function summarizeBatches(batchNames: string[], students: BatchStudent[], datesByBatch: ReadonlyMap<string, BatchDates>): BatchSummary[] {
    const byName = new Map<string, BatchSummary>();
    for (const name of batchNames) {
        const dates = datesByBatch.get(name);
        byName.set(name, {
            name, status: "", startDate: dates?.startDate ?? null, endDate: dates?.endDate ?? null,
            total: 0, running: 0, completed: 0, incomplete: 0, expelled: 0, job: 0, business: 0, furtherStudy: 0, unemployed: 0, other: 0, income: 0,
        });
    }
    for (const s of students) {
        const b = byName.get(s.batchName);
        if (!b) continue;
        b.total += 1;
        if (s.batchType === "Running") b.status = "Running";
        else b.status ||= "Completed";
        if (s.courseStatus === "Completed") b.completed += 1;
        else if (s.courseStatus === "Incomplete") b.incomplete += 1;
        else if (s.courseStatus === "Expelled") b.expelled += 1;
        else b.running += 1;
        const doing = normalizeCurrentlyDoing(s.currentlyDoing);
        if (doing === "Job") b.job += 1;
        else if (doing === "Business") b.business += 1;
        else if (doing === "StudyingFurther") b.furtherStudy += 1;
        else if (doing === "Unemployed") b.unemployed += 1;
        else if (doing === "Other") b.other += 1;
        b.income += Number(s.salary) || 0;
    }
    return [...byName.values()].sort((a, b) => compare(a.name, b.name));
}

const excelDate = (date: string | null) => (date ? batchDateToUtc(date) : NOT_SET);

/** Title and info lines across the top of a sheet; returns the next free row. */
function writeTitle(sheet: Worksheet, title: string, lines: string[], width: number): number {
    [title, ...lines].forEach((text, i) => {
        const r = i + 1;
        sheet.mergeCells(r, 1, r, width);
        const cell = sheet.getCell(r, 1);
        cell.value = text;
        cell.numFmt = "General";
        cell.font = { name: FONT, bold: true, size: i === 0 ? 16 : 11, color: { argb: i === 0 ? WHITE : TITLE_COLOR } };
        cell.fill = solid(i === 0 ? TITLE_COLOR : INFO_FILL);
        cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
        sheet.getRow(r).height = i === 0 ? 30 : 20;
    });
    return lines.length + 2;
}

function fitToPage(sheet: Worksheet, orientation: "portrait" | "landscape", headRow?: number) {
    sheet.pageSetup = {
        paperSize: 9, orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
        margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
        ...(headRow ? { printTitlesRow: `${headRow}:${headRow}` } : {}),
    };
}

const STATUS_COLORS: Record<string, string> = {
    Running: "FF1D4ED8", Completed: "FF047857", Incomplete: "FFC2410C", Expelled: "FFB91C1C",
};

const SUMMARY_COLUMNS: { key: keyof BatchSummary; label: string; width: number; color?: string }[] = [
    { key: "name", label: "Batch", width: 20 },
    { key: "status", label: "Batch Status", width: 14 },
    { key: "startDate", label: BATCH_START_DATE_LABEL, width: 16 },
    { key: "endDate", label: BATCH_END_DATE_LABEL, width: 16 },
    { key: "total", label: "Total Students", width: 12 },
    { key: "running", label: "Running", width: 12, color: STATUS_COLORS.Running },
    { key: "completed", label: "Completed", width: 12, color: STATUS_COLORS.Completed },
    { key: "incomplete", label: "Incomplete", width: 12, color: STATUS_COLORS.Incomplete },
    { key: "expelled", label: "Expelled", width: 12, color: STATUS_COLORS.Expelled },
    { key: "job", label: "Job", width: 11 },
    { key: "business", label: "Business", width: 11 },
    { key: "furtherStudy", label: "Studying Further", width: 12 },
    { key: "unemployed", label: "Unemployed", width: 13 },
    { key: "other", label: "Other", width: 11 },
    { key: "income", label: "Students Earning / Month", width: 19 },
];

function addAllBatchesSummary(sheet: Worksheet, input: BatchExportInput, batches: BatchSummary[]) {
    const width = SUMMARY_COLUMNS.length;
    sheet.columns = SUMMARY_COLUMNS.map((c) => ({ width: c.width }));
    const headRow = writeTitle(sheet, "All Batch Information — Summary", [
        `Course: ${input.courseName || NOT_SET}`,
        `Batches: ${batches.length}     Students: ${input.students.length}     Downloaded: ${formatReportDate(input.generatedOn)}`,
    ], width);

    SUMMARY_COLUMNS.forEach((c, i) => {
        const cell = sheet.getCell(headRow, i + 1);
        cell.value = c.label;
        styleHeading(cell, HEAD_COLOR);
    });
    sheet.getRow(headRow).height = 34;
    sheet.views = [frozenView(1, headRow)];
    fitToPage(sheet, "landscape", headRow);

    batches.forEach((b, ri) => {
        const row = sheet.getRow(headRow + 1 + ri);
        row.height = 21;
        SUMMARY_COLUMNS.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            const isDate = c.key === "startDate" || c.key === "endDate";
            cell.value = isDate ? excelDate(b[c.key] as string | null) : b[c.key] || (c.key === "status" ? NOT_SET : b[c.key]);
            if (isDate) cell.numFmt = DATE_FORMAT;
            if (c.key === "income") cell.numFmt = MONEY_FORMAT;
            const color = c.key === "status" ? STATUS_COLORS[b.status] : c.color;
            cell.font = { name: FONT, size: 11, bold: i < 2 || !!color, ...(color ? { color: { argb: color } } : {}) };
            cell.fill = solid(ri % 2 ? BAND_FILL : WHITE);
            cell.border = box();
            cell.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "center", indent: i === 0 ? 1 : 0 };
        });
    });

    const total = sheet.getRow(headRow + 1 + batches.length);
    total.height = 24;
    SUMMARY_COLUMNS.forEach((c, i) => {
        const cell = total.getCell(i + 1);
        if (i === 0) cell.value = "Total";
        else if (i >= 4) cell.value = batches.reduce((n, b) => n + (b[c.key] as number), 0);
        if (c.key === "income") cell.numFmt = MONEY_FORMAT;
        cell.font = { name: FONT, size: 12, bold: true, color: { argb: TITLE_COLOR } };
        cell.fill = solid(TOTAL_FILL);
        cell.border = { ...box(), top: medium };
        cell.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "center", indent: i === 0 ? 1 : 0 };
    });
}

function addSingleBatchSummary(sheet: Worksheet, input: BatchExportInput, b: BatchSummary) {
    sheet.columns = [{ width: 34 }, { width: 30 }];
    let r = writeTitle(sheet, `${b.name} — Batch Report`, [
        `Course: ${input.courseName || NOT_SET}`,
        `Downloaded: ${formatReportDate(input.generatedOn)}`,
    ], 2);
    fitToPage(sheet, "portrait");

    const sections: [string, [string, string | number | Date, { format?: string; color?: string }?][]][] = [
        ["Batch Information", [
            ["Batch", b.name],
            ["Batch Status", b.status || NOT_SET, { color: STATUS_COLORS[b.status] }],
            [BATCH_START_DATE_LABEL, excelDate(b.startDate), { format: DATE_FORMAT }],
            [BATCH_END_DATE_LABEL, excelDate(b.endDate), { format: DATE_FORMAT }],
        ]],
        ["Students", [
            ["Total Student Admitted", b.total],
            ["Running", b.running, { color: STATUS_COLORS.Running }],
            ["Completed", b.completed, { color: STATUS_COLORS.Completed }],
            ["Incomplete", b.incomplete, { color: STATUS_COLORS.Incomplete }],
            ["Expelled", b.expelled, { color: STATUS_COLORS.Expelled }],
        ]],
        ["Currently Doing", [
            ["Employed / Job", b.job],
            ["Doing Business", b.business],
            ["Studying Further", b.furtherStudy],
            ["Unemployed", b.unemployed],
            ["Other", b.other],
            ["Students Earning / Month", b.income, { format: MONEY_FORMAT }],
        ]],
    ];

    for (const [heading, rows] of sections) {
        sheet.getRow(r).height = 8;
        r += 1;
        sheet.mergeCells(r, 1, r, 2);
        styleHeading(sheet.getCell(r, 1), HEAD_COLOR);
        sheet.getCell(r, 1).value = heading;
        sheet.getRow(r).height = 24;
        r += 1;
        rows.forEach(([label, value, style], i) => {
            const row = sheet.getRow(r);
            row.height = 21;
            row.getCell(1).value = label;
            row.getCell(2).value = value;
            if (style?.format) row.getCell(2).numFmt = style.format;
            for (const col of [1, 2]) {
                const cell = row.getCell(col);
                const color = col === 2 ? style?.color : undefined;
                cell.font = { name: FONT, size: 11, bold: true, color: { argb: color ?? TITLE_COLOR } };
                cell.fill = solid(i % 2 ? BAND_FILL : WHITE);
                cell.border = box();
                cell.alignment = { vertical: "middle", horizontal: col === 1 ? "left" : "center", indent: col === 1 ? 1 : 0, wrapText: true };
            }
            r += 1;
        });
    }
}

const COLUMN_WIDTHS: Partial<Record<SheetColumn, number>> = {
    roll: 10, name: 26, dob: 14, category: 12, bloodGroup: 11, address: 36, email: 30, permanentAddress: 36,
    guardianEmail: 30, lastInstitute: 30, gpaResult: 13, tShirtSize: 11, courseGoal: 36, courseStatus: 14, salary: 16,
};
const DEFAULT_WIDTH = 20;
const CENTERED: SheetColumn[] = [
    "roll", "phone", "dob", "category", "bloodGroup", "nidBirthNo", "guardianPhone", "gpaResult",
    "tShirtSize", "courseStatus", "currentlyDoing", "salary",
];

function studentCell(student: BatchStudent, key: SheetColumn): string | number | null {
    const v = student[key];
    if (key === "salary") return Number(v) || null;
    if (key === "currentlyDoing") return currentlyDoingLabel(v) || null;
    if (key === "dob") return normalizeDob(v) || null;
    return v == null || v === "" ? null : String(v);
}

function addStudentsSheet(workbook: Workbook, input: BatchExportInput, batches: BatchSummary[]) {
    const sheet = workbook.addWorksheet(STUDENTS_SHEET, { properties: { tabColor: { argb: "FF4338CA" } } });
    const width = SHEET_COLUMNS.length + 1;
    const widths = [16, ...SHEET_COLUMNS.map((key) => COLUMN_WIDTHS[key] ?? DEFAULT_WIDTH)];
    // Text columns are typed as text for the whole column, so Excel can't turn
    // rolls, phones or NIDs (also newly typed ones) into numbers or dates.
    sheet.columns = widths.map((w, i) => ({
        width: w,
        style: i === 0 || TEXT_COLUMNS.includes(SHEET_COLUMNS[i - 1]) ? { numFmt: "@" } : {},
    }));

    const only = input.single ? batches[0] : undefined;
    const dateText = (date: string | null) => (date ? formatReportDate(date) : NOT_SET);
    const headRow = writeTitle(sheet, only ? `${only.name} — Students` : "All Batches — Students", [
        only
            ? `${BATCH_START_DATE_LABEL}: ${dateText(only.startDate)}     ${BATCH_END_DATE_LABEL}: ${dateText(only.endDate)}     Students: ${only.total}`
            : `Batches: ${batches.length}     Students: ${input.students.length}`,
    ], width);

    ["Batch", ...SHEET_COLUMNS.map((key) => SHEET_LABELS[key])].forEach((label, i) => {
        const cell = sheet.getCell(headRow, i + 1);
        cell.value = label;
        styleHeading(cell, HEAD_COLOR);
    });
    sheet.getRow(headRow).height = 30;
    sheet.views = [frozenView(3, headRow)];
    fitToPage(sheet, "landscape", headRow);

    const students = input.students.slice().sort((a, b) => compare(a.batchName, b.batchName) || compare(a.roll || "", b.roll || ""));
    sheet.autoFilter = { from: { row: headRow, column: 1 }, to: { row: headRow + students.length, column: width } };

    students.forEach((s, ri) => {
        const row = sheet.getRow(headRow + 1 + ri);
        const newBatch = ri > 0 && students[ri - 1].batchName !== s.batchName;
        let lines = 1;
        for (let col = 1; col <= width; col++) {
            const key = col === 1 ? null : SHEET_COLUMNS[col - 2];
            const value = key ? studentCell(s, key) : s.batchName;
            const cell = row.getCell(col);
            cell.value = value;
            if (key === "salary") cell.numFmt = MONEY_FORMAT;
            const color = key === "courseStatus" ? STATUS_COLORS[String(value)] : undefined;
            cell.font = { name: FONT, size: 11, bold: col <= 3 || !!color, ...(color ? { color: { argb: color } } : {}) };
            cell.fill = solid(ri % 2 ? BAND_FILL : WHITE);
            cell.border = newBatch ? { ...box(), top: medium } : box();
            const centered = !key || CENTERED.includes(key);
            cell.alignment = { vertical: "middle", horizontal: centered ? "center" : "left", indent: centered ? 0 : 1, wrapText: true };
            // Excel does not grow rows for wrapped text on its own; size it here.
            if (typeof value === "string") {
                const wrapped = value.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / (widths[col - 1] - 3))), 0);
                lines = Math.max(lines, wrapped);
            }
        }
        row.height = Math.min(409, Math.max(21, lines * 15 + 6)); // 409 is Excel's limit
    });
}

/** Adds the Summary and Students sheets; `students` holds only the batches being downloaded. */
export function addBatchInfoSheets(workbook: Workbook, input: BatchExportInput) {
    const batches = summarizeBatches(input.batchNames, input.students, input.datesByBatch);
    const summary = workbook.addWorksheet(SUMMARY_SHEET, { properties: { tabColor: { argb: HEAD_COLOR } } });
    if (input.single && batches[0]) addSingleBatchSummary(summary, input, batches[0]);
    else addAllBatchesSummary(summary, input, batches);
    addStudentsSheet(workbook, input, batches);
}
