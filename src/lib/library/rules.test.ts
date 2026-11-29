import { describe, expect, it } from "vitest";
import {
    addDays,
    copyCounts,
    daysBetween,
    daysLeft,
    isActiveStatus,
    isOverdue,
    isValidDateString,
    staffTransition,
    todayInDhaka,
    validateExtension,
    validateMaxLoanDays,
    validateRequestWindow,
    validateTotalCopies,
} from "./rules";

describe("dates", () => {
    it("uses Bangladesh time for today", () => {
        // 2026-11-29 20:30 UTC is already 30 Nov 02:30 in Dhaka.
        expect(todayInDhaka(new Date("2026-11-29T20:30:00Z"))).toBe("2026-11-30");
        expect(todayInDhaka(new Date("2026-11-29T10:00:00Z"))).toBe("2026-11-29");
    });

    it("validates calendar dates", () => {
        expect(isValidDateString("2026-02-28")).toBe(true);
        expect(isValidDateString("2026-02-30")).toBe(false);
        expect(isValidDateString("2026-2-3")).toBe(false);
        expect(isValidDateString(20261201)).toBe(false);
    });

    it("counts days across month ends", () => {
        expect(daysBetween("2026-11-29", "2026-12-13")).toBe(14);
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
        expect(daysLeft("2026-12-01", "2026-12-03")).toBe(-2);
    });
});

describe("copyCounts", () => {
    it("never goes below zero", () => {
        expect(copyCounts(3, 1)).toEqual({ total: 3, out: 1, available: 2 });
        expect(copyCounts(2, 2).available).toBe(0);
        expect(copyCounts(1, 3).available).toBe(0);
    });

    it("holds a copy for pending, approved and borrowed only", () => {
        expect(["PENDING", "APPROVED", "BORROWED"].every(isActiveStatus)).toBe(true);
        expect(["RETURNED", "REJECTED", "CANCELLED", "LOST", "DAMAGED"].some(isActiveStatus)).toBe(false);
    });
});

describe("validateRequestWindow", () => {
    const base = { maxLoanDays: 14, today: "2026-11-29" };

    it("accepts a window inside the limit", () => {
        expect(validateRequestWindow({ ...base, startDate: "2026-11-29", dueDate: "2026-12-13" }).ok).toBe(true);
        expect(validateRequestWindow({ ...base, startDate: "2026-11-29", dueDate: "2026-11-29" }).ok).toBe(true);
    });

    it("rejects past starts, far-off starts, reversed and over-long windows", () => {
        expect(validateRequestWindow({ ...base, startDate: "2026-11-28", dueDate: "2026-12-01" }).ok).toBe(false);
        expect(validateRequestWindow({ ...base, startDate: "2026-12-10", dueDate: "2026-12-12" }).ok).toBe(false);
        expect(validateRequestWindow({ ...base, startDate: "2026-12-01", dueDate: "2026-11-30" }).ok).toBe(false);
        expect(validateRequestWindow({ ...base, startDate: "2026-11-29", dueDate: "2026-12-14" }).ok).toBe(false);
        expect(validateRequestWindow({ ...base, startDate: "", dueDate: "2026-12-01" }).ok).toBe(false);
    });
});

describe("validateExtension", () => {
    const base = { currentDueDate: "2026-12-05", maxLoanDays: 14, today: "2026-12-01" };

    it("must move the date later, within the limit from today", () => {
        expect(validateExtension({ ...base, requestedDueDate: "2026-12-10" }).ok).toBe(true);
        expect(validateExtension({ ...base, requestedDueDate: "2026-12-05" }).ok).toBe(false);
        expect(validateExtension({ ...base, requestedDueDate: "2026-12-16" }).ok).toBe(false);
    });

    it("lets an overdue student ask for a date from today", () => {
        expect(
            validateExtension({ currentDueDate: "2026-11-25", requestedDueDate: "2026-12-05", maxLoanDays: 14, today: "2026-12-01" }).ok
        ).toBe(true);
    });
});

describe("validateTotalCopies / validateMaxLoanDays", () => {
    it("cannot go below copies already out", () => {
        expect(validateTotalCopies(2, 2).ok).toBe(true);
        expect(validateTotalCopies(1, 2).ok).toBe(false);
        expect(validateTotalCopies(1.5, 0).ok).toBe(false);
        expect(validateTotalCopies(-1, 0).ok).toBe(false);
    });

    it("bounds max days", () => {
        expect(validateMaxLoanDays(14).ok).toBe(true);
        expect(validateMaxLoanDays(0).ok).toBe(false);
        expect(validateMaxLoanDays(400).ok).toBe(false);
        expect(validateMaxLoanDays("7").ok).toBe(false);
    });
});

describe("staffTransition", () => {
    it("walks the normal cycle", () => {
        expect(staffTransition("approve", "PENDING")).toEqual({ ok: true, to: "APPROVED" });
        expect(staffTransition("issue", "APPROVED")).toEqual({ ok: true, to: "BORROWED" });
        expect(staffTransition("return", "BORROWED")).toEqual({ ok: true, to: "RETURNED" });
    });

    it("allows handing over straight from pending, cancelling a no-show and losses", () => {
        expect(staffTransition("issue", "PENDING").ok).toBe(true);
        expect(staffTransition("cancel", "APPROVED").ok).toBe(true);
        expect(staffTransition("lost", "BORROWED").ok).toBe(true);
        expect(staffTransition("damaged", "RETURNED").ok).toBe(true);
    });

    it("refuses out-of-order steps", () => {
        expect(staffTransition("return", "PENDING").ok).toBe(false);
        expect(staffTransition("approve", "BORROWED").ok).toBe(false);
        expect(staffTransition("reject", "APPROVED").ok).toBe(false);
        expect(staffTransition("lost", "RETURNED").ok).toBe(false);
    });
});

describe("isOverdue", () => {
    it("only borrowed books past their date", () => {
        expect(isOverdue({ status: "BORROWED", dueDate: "2026-11-28" }, "2026-11-29")).toBe(true);
        expect(isOverdue({ status: "BORROWED", dueDate: "2026-11-29" }, "2026-11-29")).toBe(false);
        expect(isOverdue({ status: "APPROVED", dueDate: "2026-11-28" }, "2026-11-29")).toBe(false);
    });
});
