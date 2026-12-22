import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
    DETAILS_SHEET,
    DURATION_FORMAT,
    EMPTY_MESSAGE,
    SUMMARY_SHEET,
    TIME_FORMAT,
    addTeacherClassReportSheets,
    buildClassMatrix,
    frozenView,
    classComments,
    dayName,
    formatReportDate,
    summarizeByTeacher,
    teacherClassReportFileName,
    type ReportClass,
    type ReportHeader,
} from "./teacherClassReportExport";

let seq = 0;
const cls = (over: Partial<ReportClass>): ReportClass => ({
    id: `c${++seq}`,
    teacherUid: "t1",
    teacherName: "Rahim",
    batchName: "Batch 14",
    subjectName: "Sales",
    date: "2026-12-01",
    topic: "Intro",
    startTime: "09:00",
    endTime: "10:00",
    durationMin: 60,
    enteredByAdmin: false,
    enteredByName: "",
    ...over,
});

const header: ReportHeader = {
    courseName: "Art of Sales & Marketing",
    from: "2026-12-01",
    to: "2026-12-22",
    filters: [{ label: "Batch", value: "Batch 14" }, { label: "Subject", value: "" }],
};

async function roundTrip(classes: ReportClass[], h: ReportHeader = header) {
    const workbook = new ExcelJS.Workbook();
    addTeacherClassReportSheets(workbook, h, classes);
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
    return reopened;
}

/** ExcelJS reads time-formatted numbers back as Dates; turn them into the stored day fraction. */
const serial = (v: unknown) => (v instanceof Date ? (v.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000 : v);

/** Row number of the first cell in column A holding this value. */
function findRow(sheet: ExcelJS.Worksheet, value: unknown): number {
    let found = -1;
    sheet.eachRow((row, n) => {
        if (found < 0 && row.getCell(1).value === value) found = n;
    });
    return found;
}

describe("teacher class report helpers", () => {
    it("formats dates, days and file names", () => {
        expect(formatReportDate("2026-12-05")).toBe("05 Dec 2026");
        expect(formatReportDate("")).toBe("All dates");
        expect(dayName("2026-12-05")).toBe("Saturday");
        expect(dayName("2026-12-22")).toBe("Tuesday");
        expect(teacherClassReportFileName("2026-12-01", "2026-12-22")).toBe("teacher-class-report_2026-12-01_2026-12-22.xlsx");
    });

    it("puts the topic, context and admin note in comments", () => {
        expect(classComments(cls({ topic: "Pricing" }))).toBe("Pricing\nSubject: Sales · Batch: Batch 14");
        expect(classComments(cls({ topic: "Pricing", enteredByAdmin: true, enteredByName: "Karim" }))).toBe(
            "Pricing\nSubject: Sales · Batch: Batch 14\nNote: entered by Karim (admin)"
        );
    });

    it("totals per teacher, most time first", () => {
        const totals = summarizeByTeacher([
            cls({ teacherUid: "t1", durationMin: 60 }),
            cls({ teacherUid: "t2", teacherName: "Karim", durationMin: 90 }),
            cls({ teacherUid: "t1", durationMin: 45 }),
        ]);
        expect(totals).toEqual([
            { teacherUid: "t1", teacherName: "Rahim", classes: 2, totalMinutes: 105 },
            { teacherUid: "t2", teacherName: "Karim", classes: 1, totalMinutes: 90 },
        ]);
    });

    it("keeps several classes of one teacher on one date as separate rows, oldest date first", () => {
        const a = cls({ date: "2026-12-02", startTime: "14:00", endTime: "15:00" });
        const b = cls({ date: "2026-12-02", startTime: "09:00", endTime: "10:00" });
        const c = cls({ date: "2026-12-02", startTime: "09:00", endTime: "10:00", teacherUid: "t2", teacherName: "Karim" });
        const d = cls({ date: "2026-12-01" });
        const matrix = buildClassMatrix([a, b, c, d], [{ teacherUid: "t1" }, { teacherUid: "t2" }]);
        expect(matrix.map((m) => m.date)).toEqual(["2026-12-01", "2026-12-02"]);
        expect(matrix[0].rows).toEqual([[d, null]]);
        expect(matrix[1].rows).toEqual([
            [b, c],
            [a, null],
        ]);
    });
});

describe("teacher class report workbook", () => {
    const classes = [
        cls({ date: "2026-12-02", startTime: "14:30", endTime: "16:00", durationMin: 90, topic: "Negotiation" }),
        cls({ date: "2026-12-02", startTime: "09:00", endTime: "10:00", durationMin: 60, topic: "Pricing", enteredByAdmin: true, enteredByName: "Admin A" }),
        cls({ date: "2026-12-02", teacherUid: "t2", teacherName: "Karim", startTime: "11:00", endTime: "11:45", durationMin: 45, topic: "Branding" }),
        cls({ date: "2026-12-05", teacherUid: "t2", teacherName: "Karim", startTime: "10:00", endTime: "12:00", durationMin: 120, topic: "Digital" }),
    ];

    it("has exactly two sheets: Summary then Class Details", async () => {
        const wb = await roundTrip(classes);
        expect(wb.worksheets.map((s) => s.name)).toEqual([SUMMARY_SHEET, DETAILS_SHEET]);
    });

    it("summary shows course, period and per-teacher class count and total time (no minutes column)", async () => {
        const sheet = (await roundTrip(classes)).getWorksheet(SUMMARY_SHEET)!;
        expect(sheet.getCell("A2").value).toBe("Course: Art of Sales & Marketing");
        expect(sheet.getCell("A3").value).toBe("From: 01 Dec 2026     To: 22 Dec 2026");
        expect(sheet.getCell("A4").value).toBe("Batch: Batch 14");

        const head = findRow(sheet, "Teacher");
        expect(sheet.getRow(head).values).toEqual([, "Teacher", "Classes", "Total Time"]);
        expect(sheet.getRow(head).getCell(1).fill).toMatchObject({ type: "pattern", pattern: "solid" });
        expect(sheet.columnCount).toBe(3);

        // Karim 165m, Rahim 150m.
        expect(sheet.getRow(head + 1).getCell(1).value).toBe("Karim");
        expect(sheet.getRow(head + 1).getCell(2).value).toBe(2);
        expect(serial(sheet.getRow(head + 1).getCell(3).value)).toBeCloseTo(165 / 1440);
        expect(sheet.getRow(head + 1).getCell(3).numFmt).toBe(DURATION_FORMAT);
        expect(sheet.getRow(head + 2).getCell(1).value).toBe("Rahim");
        expect(sheet.getRow(head + 3).getCell(1).value).toBe("Total");
        expect(sheet.getRow(head + 3).getCell(2).value).toBe(4);
        expect(serial(sheet.getRow(head + 3).getCell(3).value)).toBeCloseTo(315 / 1440);
    });

    it("class details is a Date × teacher matrix that keeps every class", async () => {
        const sheet = (await roundTrip(classes)).getWorksheet(DETAILS_SHEET)!;
        const groupRow = findRow(sheet, "Date");
        const sub = sheet.getRow(groupRow + 1);

        // Karim's group first (more time), then Rahim's; four columns each.
        expect(sheet.getRow(groupRow).getCell(3).value).toBe("Karim");
        expect(sheet.getRow(groupRow).getCell(7).value).toBe("Rahim");
        expect(sheet.getCell(groupRow, 2).value).toBe("Day");
        expect([3, 4, 5, 6].map((c) => sub.getCell(c).value)).toEqual(["Start Time", "End Time", "Duration", "Comments"]);
        expect([7, 8, 9, 10].map((c) => sub.getCell(c).value)).toEqual(["Start Time", "End Time", "Duration", "Comments"]);
        expect(sheet.getRow(groupRow).getCell(3).fill).not.toEqual(sheet.getRow(groupRow).getCell(7).fill);

        // 2 Dec: Rahim has two classes → two rows; the date is merged across them.
        const first = groupRow + 2;
        expect(sheet.getCell(first, 1).value).toEqual(new Date("2026-12-02T00:00:00Z"));
        expect(sheet.getCell(first, 1).numFmt).toBe("dd mmm yyyy");
        expect(sheet.getCell(first, 2).value).toBe("Wednesday");
        expect(sheet.getCell(first + 1, 1).isMerged).toBe(true);
        expect(sheet.getCell(first + 1, 1).master.address).toBe(sheet.getCell(first, 1).address);

        expect(serial(sheet.getCell(first, 3).value)).toBeCloseTo(11 / 24);
        expect(sheet.getCell(first, 3).numFmt).toBe(TIME_FORMAT);
        expect(sheet.getCell(first, 6).value).toBe("Branding\nSubject: Sales · Batch: Batch 14");
        expect(serial(sheet.getCell(first, 7).value)).toBeCloseTo(9 / 24);
        expect(serial(sheet.getCell(first, 9).value)).toBeCloseTo(60 / 1440);
        expect(sheet.getCell(first, 10).value).toContain("Note: entered by Admin A (admin)");
        expect(serial(sheet.getCell(first + 1, 7).value)).toBeCloseTo(14.5 / 24);
        expect(serial(sheet.getCell(first + 1, 8).value)).toBeCloseTo(16 / 24);
        expect(sheet.getCell(first + 1, 10).value).toContain("Negotiation");
        expect(sheet.getCell(first + 1, 3).value).toBeNull();

        // 5 Dec: one row, only Karim.
        expect(sheet.getCell(first + 2, 1).value).toEqual(new Date("2026-12-05T00:00:00Z"));
        expect(sheet.getCell(first + 2, 6).value).toContain("Digital");
        expect(sheet.getCell(first + 2, 7).value).toBeNull();

        // Totals row, and every class appears once.
        expect(sheet.getCell(first + 3, 1).value).toBe("Total");
        expect(serial(sheet.getCell(first + 3, 5).value)).toBeCloseTo(165 / 1440);
        expect(sheet.getCell(first + 3, 6).value).toBe("2 classes");
        expect(sheet.getCell(first + 3, 10).value).toBe("2 classes");
        let filled = 0;
        for (let r = first; r < first + 3; r++) for (const c of [3, 7]) if (sheet.getCell(r, c).value !== null) filled++;
        expect(filled).toBe(classes.length);

        expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: groupRow + 1 });
    });

    it("writes both sheets with a clear message when nothing matches the filters", async () => {
        const wb = await roundTrip([], { courseName: "ASM", from: "", to: "2026-12-22" });
        const summary = wb.getWorksheet(SUMMARY_SHEET)!;
        expect(summary.getCell("A3").value).toBe("From: All dates     To: 22 Dec 2026");
        expect(summary.getCell("A4").value).toBe("All teachers, subjects and batches");
        expect(summary.getCell(findRow(summary, "Teacher") + 1, 1).value).toBe(EMPTY_MESSAGE);
        const details = wb.getWorksheet(DETAILS_SHEET)!;
        expect(details.getCell(findRow(details, "Date") + 2, 1).value).toBe(EMPTY_MESSAGE);
    });

    // Regression: Excel showed the headings twice on open, because the active
    // cell was left at A1 (inside the frozen rows) and Excel scrolled the lower
    // pane back up to it.
    const views: [string, ReportClass[], ReportHeader][] = [
        ["all teachers", classes, header],
        ["one teacher", classes.filter((c) => c.teacherUid === "t2"), { ...header, filters: [{ label: "Teacher", value: "Karim" }] }],
        ["no classes", [], header],
    ];
    it.each(views)("opens both sheets scrolled to the first row under the frozen headings (%s)", async (_label, list, h) => {
        const workbook = new ExcelJS.Workbook();
        addTeacherClassReportSheets(workbook, h, list);
        const zip = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());

        for (const [file, expected] of [
            ["xl/worksheets/sheet1.xml", { xSplit: 0, ySplit: 6, cell: "A7" }],
            ["xl/worksheets/sheet2.xml", { xSplit: 2, ySplit: 7, cell: "C8" }],
        ] as const) {
            const xml = await zip.file(file)!.async("string");
            const pane = xml.match(/<pane ([^>]*)\/>/)?.[1] ?? "";
            const selection = xml.match(/<selection ([^>]*)\/>/)?.[1] ?? "";
            const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];

            expect(attr(pane, "state"), file).toBe("frozen");
            expect(Number(attr(pane, "ySplit")), file).toBe(expected.ySplit);
            expect(Number(attr(pane, "xSplit") ?? 0), file).toBe(expected.xSplit);
            expect(attr(pane, "topLeftCell"), file).toBe(expected.cell);
            // The active cell must be in the scrolling pane, not A1.
            expect(attr(selection, "pane"), file).toBe(attr(pane, "activePane"));
            expect(attr(selection, "activeCell"), file).toBe(expected.cell);
            expect(attr(selection, "sqref"), file).toBe(expected.cell);
        }
    });

    it("frozenView puts the top-left and active cell just past the split", () => {
        expect(frozenView(0, 6)).toEqual({ state: "frozen", xSplit: 0, ySplit: 6, topLeftCell: "A7", activeCell: "A7" });
        expect(frozenView(2, 7)).toMatchObject({ topLeftCell: "C8", activeCell: "C8" });
        expect(frozenView(27, 1)).toMatchObject({ topLeftCell: "AB2" });
    });
});
