import type { Workbook } from "exceljs";
import { BATCH_END_DATE_LABEL, BATCH_START_DATE_LABEL, batchDateToUtc, type BatchDates } from "@/lib/batchDates";

export function addBatchDatesSheet(workbook: Workbook, batchNames: string[], datesByBatch: ReadonlyMap<string, BatchDates>) {
    const sheet = workbook.addWorksheet("Batch Dates", { views: [{ state: "frozen", ySplit: 1 }] });
    const format = "dd mmm yyyy";
    sheet.columns = [
        { header: "Batch", key: "batch", width: 24 },
        { header: BATCH_START_DATE_LABEL, key: "startDate", width: 23, style: { numFmt: format } },
        { header: BATCH_END_DATE_LABEL, key: "endDate", width: 23, style: { numFmt: format } },
    ];

    for (const batchName of batchNames) {
        const dates = datesByBatch.get(batchName);
        sheet.addRow({
            batch: batchName,
            startDate: dates?.startDate ? batchDateToUtc(dates.startDate) : null,
            endDate: dates?.endDate ? batchDateToUtc(dates.endDate) : null,
        });
    }
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = "A1:C1";
}
