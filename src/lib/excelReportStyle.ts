// Shared look of the portal's styled .xlsx reports: colours, borders, headings
// and frozen panes. Types only from exceljs, so pages can load it on demand.

import type { Border, Borders, Cell, Fill, WorksheetView } from "exceljs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" → "05 Dec 2026"; empty → "All dates". */
export function formatReportDate(date: string): string {
    if (!date) return "All dates";
    const [y, m, d] = date.split("-");
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

export const TITLE_COLOR = "FF064E3B";
export const HEAD_COLOR = "FF047857";
export const INFO_FILL = "FFECFDF5";
export const BAND_FILL = "FFF8FAFC";
export const TOTAL_FILL = "FFD1FAE5";
export const WHITE = "FFFFFFFF";

export const solid = (argb: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
export const thin: Partial<Border> = { style: "thin", color: { argb: "FFCBD5E1" } };
export const medium: Partial<Border> = { style: "medium", color: { argb: "FF64748B" } };
export const box = (left: Partial<Border> = thin): Partial<Borders> => ({ top: thin, bottom: thin, left, right: thin });

export function styleHeading(cell: Cell, fill: string, color = WHITE) {
    cell.font = { name: "Calibri", bold: true, color: { argb: color }, size: 11 };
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
