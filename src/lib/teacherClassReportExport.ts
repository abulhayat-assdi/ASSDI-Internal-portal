// Teacher Class Report — the one .xlsx an admin downloads from the report page.
//
// Sheet 1 "Summary": classes and total time per teacher.
// Sheet 2 "Class Details": an attendance-sheet-style matrix — Date and Day on
// the left, then a column group per teacher (Start, End, Duration, Comments).
// When a teacher took several classes on one date, that date gets one row per
// class, so nothing is overwritten or dropped.
//
// Kept free of browser APIs so it can be tested in Node; the page loads
// exceljs on demand and passes the workbook in.

import type { Border, Borders, Cell, Fill, Workbook, Worksheet, WorksheetView } from "exceljs";
import { TIME_RE, toMinutes } from "@/lib/teacherClassLog";

export interface ReportClass {
    id: string;
    teacherUid: string;
    teacherName: string;
    batchName: string;
    subjectName: string;
    date: string; // YYYY-MM-DD
    topic: string;
    startTime: string; // HH:mm
    endTime: string; // HH:mm
    durationMin: number;
    enteredByAdmin: boolean;
    enteredByName: string;
}

export interface ReportHeader {
    courseName: string;
    /** YYYY-MM-DD, or empty when the filter is cleared. */
    from: string;
    to: string;
    /** The other filters in use, e.g. { label: "Batch", value: "Batch 14" }; omit "all". */
    filters?: { label: string; value: string }[];
}

export interface TeacherTotal {
    teacherUid: string;
    teacherName: string;
    classes: number;
    totalMinutes: number;
}

export const SUMMARY_SHEET = "Summary";
export const DETAILS_SHEET = "Class Details";
export const EMPTY_MESSAGE = "No classes found for the selected filters.";
export const TIME_FORMAT = "h:mm AM/PM";
export const DURATION_FORMAT = '[h]"h" mm"m"';
export const GROUP_HEADERS = ["Start Time", "End Time", "Duration", "Comments"] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "2026-12-05" → "05 Dec 2026"; empty → "All dates". */
export function formatReportDate(date: string): string {
    if (!date) return "All dates";
    const [y, m, d] = date.split("-");
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "2026-12-05" → "Saturday" (the date is a calendar day, so read it in UTC). */
export function dayName(date: string): string {
    return DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

/** "HH:mm" → Excel time (fraction of a day), so the cell sorts and formats as a time. */
export function excelTime(time: string): number | string {
    return TIME_RE.test(time) ? toMinutes(time) / 1440 : time;
}

/** Minutes → Excel duration (fraction of a day), shown with DURATION_FORMAT. */
export const excelDuration = (minutes: number) => minutes / 1440;

/** Topic first, then the subject/batch and who entered it — everything the on-screen row says. */
export function classComments(c: ReportClass): string {
    const lines = [c.topic.trim() || "—"];
    const context = [c.subjectName && `Subject: ${c.subjectName}`, c.batchName && `Batch: ${c.batchName}`].filter(Boolean);
    if (context.length) lines.push(context.join(" · "));
    if (c.enteredByAdmin) lines.push(`Note: entered by ${c.enteredByName || "admin"} (admin)`);
    return lines.join("\n");
}

/** Per-teacher totals, ordered like the on-screen summary: most time first, then name. */
export function summarizeByTeacher(classes: ReportClass[]): TeacherTotal[] {
    const byTeacher = new Map<string, TeacherTotal>();
    for (const c of classes) {
        const row = byTeacher.get(c.teacherUid) ?? { teacherUid: c.teacherUid, teacherName: c.teacherName, classes: 0, totalMinutes: 0 };
        row.classes += 1;
        row.totalMinutes += c.durationMin;
        byTeacher.set(c.teacherUid, row);
    }
    return [...byTeacher.values()].sort(
        (a, b) => b.totalMinutes - a.totalMinutes || a.teacherName.localeCompare(b.teacherName)
    );
}

export interface MatrixDate {
    date: string;
    /** rows[k][t] = the k-th class (by start time) of teachers[t] on this date, or null. */
    rows: (ReportClass | null)[][];
}

/** Dates (oldest first) that have classes, each with as many rows as its busiest teacher needs. */
export function buildClassMatrix(classes: ReportClass[], teachers: { teacherUid: string }[]): MatrixDate[] {
    const column = new Map(teachers.map((t, i) => [t.teacherUid, i]));
    const byDate = new Map<string, ReportClass[][]>();
    for (const c of classes) {
        const t = column.get(c.teacherUid);
        if (t === undefined) continue;
        const perTeacher = byDate.get(c.date) ?? teachers.map(() => []);
        perTeacher[t].push(c);
        byDate.set(c.date, perTeacher);
    }
    return [...byDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, perTeacher]) => {
            for (const list of perTeacher) {
                list.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime) || a.id.localeCompare(b.id));
            }
            const height = Math.max(...perTeacher.map((l) => l.length));
            const rows = Array.from({ length: height }, (_, k) => perTeacher.map((l) => l[k] ?? null));
            return { date, rows };
        });
}

// ---------------------------------------------------------------- styling

/** Dark heading / light tint pairs, one per teacher group (cycled). */
const GROUP_COLORS: [string, string][] = [
    ["FF0F766E", "FFCCFBF1"], // teal
    ["FF4338CA", "FFE0E7FF"], // indigo
    ["FFB45309", "FFFEF3C7"], // amber
    ["FFBE123C", "FFFFE4E6"], // rose
    ["FF6D28D9", "FFEDE9FE"], // violet
    ["FF0369A1", "FFE0F2FE"], // sky
    ["FF15803D", "FFDCFCE7"], // green
    ["FFC2410C", "FFFFEDD5"], // orange
];
const TITLE_COLOR = "FF064E3B";
const HEAD_COLOR = "FF047857";
const INFO_FILL = "FFECFDF5";
const BAND_FILL = "FFF8FAFC";
const TOTAL_FILL = "FFD1FAE5";
const WHITE = "FFFFFFFF";

const solid = (argb: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: Partial<Border> = { style: "thin", color: { argb: "FFCBD5E1" } };
const medium: Partial<Border> = { style: "medium", color: { argb: "FF64748B" } };
const box = (left: Partial<Border> = thin): Partial<Borders> => ({ top: thin, bottom: thin, left, right: thin });

function styleHeading(cell: Cell, fill: string, color = WHITE) {
    cell.font = { bold: true, color: { argb: color }, size: 11 };
    cell.fill = solid(fill);
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = box();
}

/** "A1"-style address; col and row are 1-based. */
function address(col: number, row: number): string {
    let letters = "";
    for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
    return `${letters}${row}`;
}

/**
 * Freeze the top `ySplit` rows and left `xSplit` columns, opening at the first
 * scrolling cell. The active cell must sit in that scrolling pane: ExcelJS
 * otherwise leaves it at A1 (inside the frozen area), and Excel then scrolls
 * the lower pane back to row 1, so the headings show twice when the file opens.
 */
export function frozenView(xSplit: number, ySplit: number): Partial<WorksheetView> {
    const cell = address(xSplit + 1, ySplit + 1);
    return { state: "frozen", xSplit, ySplit, topLeftCell: cell, activeCell: cell };
}

/** Title, course and period lines across the top of a sheet; returns the next free row. */
function writeHeaderBlock(sheet: Worksheet, title: string, header: ReportHeader, width: number): number {
    const lines: [string, number, boolean][] = [
        [title, 16, true],
        [`Course: ${header.courseName || "—"}`, 11, true],
        [`From: ${formatReportDate(header.from)}     To: ${formatReportDate(header.to)}`, 11, true],
    ];
    const filters = header.filters?.filter((f) => f.value) ?? [];
    lines.push([filters.length ? filters.map((f) => `${f.label}: ${f.value}`).join("   |   ") : "All teachers, subjects and batches", 10, false]);

    lines.forEach(([text, size, bold], i) => {
        const r = i + 1;
        sheet.mergeCells(r, 1, r, width);
        const cell = sheet.getCell(r, 1);
        cell.value = text;
        cell.font = { bold, size, color: { argb: i === 0 ? WHITE : TITLE_COLOR } };
        cell.fill = solid(i === 0 ? TITLE_COLOR : INFO_FILL);
        cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
        sheet.getRow(r).height = i === 0 ? 28 : 18;
    });
    sheet.getRow(lines.length + 1).height = 8;
    return lines.length + 2;
}

function writeEmptyRow(sheet: Worksheet, row: number, width: number) {
    sheet.mergeCells(row, 1, row, width);
    const cell = sheet.getCell(row, 1);
    cell.value = EMPTY_MESSAGE;
    cell.font = { italic: true, color: { argb: "FF64748B" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = box();
    sheet.getRow(row).height = 24;
}

// ---------------------------------------------------------------- sheets

function addSummarySheet(workbook: Workbook, header: ReportHeader, totals: TeacherTotal[]) {
    const sheet = workbook.addWorksheet(SUMMARY_SHEET, { properties: { tabColor: { argb: HEAD_COLOR } } });
    sheet.columns = [{ width: 34 }, { width: 14 }, { width: 16 }];
    const headRow = writeHeaderBlock(sheet, "Teacher Class Report — Summary", header, 3);

    ["Teacher", "Classes", "Total Time"].forEach((label, i) => {
        const cell = sheet.getCell(headRow, i + 1);
        cell.value = label;
        styleHeading(cell, HEAD_COLOR);
    });
    sheet.getRow(headRow).height = 22;
    sheet.views = [frozenView(0, headRow)];

    if (!totals.length) {
        writeEmptyRow(sheet, headRow + 1, 3);
        return;
    }

    totals.forEach((t, i) => {
        const row = sheet.getRow(headRow + 1 + i);
        row.values = [t.teacherName, t.classes, excelDuration(t.totalMinutes)];
        row.height = 18;
        row.eachCell((cell, col) => {
            cell.border = box();
            cell.fill = solid(i % 2 ? BAND_FILL : WHITE);
            cell.alignment = { vertical: "middle", horizontal: col === 1 ? "left" : "center", indent: col === 1 ? 1 : 0 };
        });
        row.getCell(3).numFmt = DURATION_FORMAT;
    });

    const total = sheet.getRow(headRow + 1 + totals.length);
    total.values = [
        "Total",
        totals.reduce((n, t) => n + t.classes, 0),
        excelDuration(totals.reduce((n, t) => n + t.totalMinutes, 0)),
    ];
    total.height = 20;
    total.eachCell((cell, col) => {
        cell.font = { bold: true, color: { argb: TITLE_COLOR } };
        cell.fill = solid(TOTAL_FILL);
        cell.border = { ...box(), top: medium };
        cell.alignment = { vertical: "middle", horizontal: col === 1 ? "left" : "center", indent: col === 1 ? 1 : 0 };
    });
    total.getCell(3).numFmt = DURATION_FORMAT;
}

const COMMENT_WIDTH = 44;

function addDetailsSheet(workbook: Workbook, header: ReportHeader, classes: ReportClass[], teachers: TeacherTotal[]) {
    const sheet = workbook.addWorksheet(DETAILS_SHEET, { properties: { tabColor: { argb: GROUP_COLORS[1][0] } } });
    const width = 2 + teachers.length * GROUP_HEADERS.length;
    sheet.columns = [
        { width: 14 },
        { width: 12 },
        ...teachers.flatMap(() => [{ width: 12 }, { width: 12 }, { width: 12 }, { width: COMMENT_WIDTH }]),
    ];
    const groupRow = writeHeaderBlock(sheet, "Teacher Class Report — Class Details", header, Math.max(width, 6));
    const subRow = groupRow + 1;

    // Date / Day span both heading rows.
    (["Date", "Day"] as const).forEach((label, i) => {
        sheet.mergeCells(groupRow, i + 1, subRow, i + 1);
        const cell = sheet.getCell(groupRow, i + 1);
        cell.value = label;
        styleHeading(cell, TITLE_COLOR);
    });

    teachers.forEach((t, ti) => {
        const [dark, light] = GROUP_COLORS[ti % GROUP_COLORS.length];
        const first = 3 + ti * GROUP_HEADERS.length;
        sheet.mergeCells(groupRow, first, groupRow, first + GROUP_HEADERS.length - 1);
        const name = sheet.getCell(groupRow, first);
        name.value = t.teacherName;
        styleHeading(name, dark);
        name.border = box(medium);
        GROUP_HEADERS.forEach((label, gi) => {
            const cell = sheet.getCell(subRow, first + gi);
            cell.value = label;
            styleHeading(cell, light, dark);
            if (gi === 0) cell.border = box(medium);
        });
    });
    sheet.getRow(groupRow).height = 24;
    sheet.getRow(subRow).height = 20;
    sheet.views = [frozenView(2, subRow)];

    if (!classes.length || !teachers.length) {
        writeEmptyRow(sheet, subRow + 1, Math.max(width, 6));
        return;
    }

    let r = subRow + 1;
    buildClassMatrix(classes, teachers).forEach(({ date, rows }, di) => {
        const band = solid(di % 2 ? BAND_FILL : WHITE);
        const top = r;
        rows.forEach((slots) => {
            const row = sheet.getRow(r);
            let lines = 1;
            for (let col = 1; col <= width; col++) {
                const cell = row.getCell(col);
                cell.fill = band;
                cell.border = box(col > 2 && (col - 3) % GROUP_HEADERS.length === 0 ? medium : thin);
                cell.alignment = { vertical: "middle", horizontal: "center" };
            }
            slots.forEach((c, ti) => {
                if (!c) return;
                const first = 3 + ti * GROUP_HEADERS.length;
                row.getCell(first).value = excelTime(c.startTime);
                row.getCell(first).numFmt = TIME_FORMAT;
                row.getCell(first + 1).value = excelTime(c.endTime);
                row.getCell(first + 1).numFmt = TIME_FORMAT;
                row.getCell(first + 2).value = excelDuration(c.durationMin);
                row.getCell(first + 2).numFmt = DURATION_FORMAT;
                const comments = classComments(c);
                const cell = row.getCell(first + 3);
                cell.value = comments;
                cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
                // Excel does not grow rows for wrapped text on its own; size it here.
                const wrapped = comments.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / (COMMENT_WIDTH - 4))), 0);
                lines = Math.max(lines, wrapped);
            });
            row.height = Math.max(20, lines * 15 + 6);
            r++;
        });

        // One Date / Day for all of this date's rows.
        if (rows.length > 1) {
            sheet.mergeCells(top, 1, r - 1, 1);
            sheet.mergeCells(top, 2, r - 1, 2);
        }
        const dateCell = sheet.getCell(top, 1);
        dateCell.value = new Date(`${date}T00:00:00Z`);
        dateCell.numFmt = "dd mmm yyyy";
        dateCell.font = { bold: true, color: { argb: TITLE_COLOR } };
        sheet.getCell(top, 2).value = dayName(date);
    });

    // Per-teacher totals under the matrix.
    const total = sheet.getRow(r);
    total.height = 22;
    for (let col = 1; col <= width; col++) {
        const cell = total.getCell(col);
        cell.font = { bold: true, color: { argb: TITLE_COLOR } };
        cell.fill = solid(TOTAL_FILL);
        cell.border = { ...box(col > 2 && (col - 3) % GROUP_HEADERS.length === 0 ? medium : thin), top: medium };
        cell.alignment = { vertical: "middle", horizontal: "center" };
    }
    sheet.mergeCells(r, 1, r, 2);
    total.getCell(1).value = "Total";
    teachers.forEach((t, ti) => {
        const first = 3 + ti * GROUP_HEADERS.length;
        total.getCell(first + 2).value = excelDuration(t.totalMinutes);
        total.getCell(first + 2).numFmt = DURATION_FORMAT;
        total.getCell(first + 3).value = `${t.classes} ${t.classes === 1 ? "class" : "classes"}`;
        total.getCell(first + 3).alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    });
}

/** Adds the Summary and Class Details sheets for these (already filtered) classes. */
export function addTeacherClassReportSheets(workbook: Workbook, header: ReportHeader, classes: ReportClass[]) {
    const teachers = summarizeByTeacher(classes);
    addSummarySheet(workbook, header, teachers);
    addDetailsSheet(workbook, header, classes, teachers);
}

/** "teacher-class-report_2026-12-01_2026-12-22.xlsx" */
export function teacherClassReportFileName(from: string, to: string): string {
    return `teacher-class-report_${from || "start"}_${to || "today"}.xlsx`;
}
