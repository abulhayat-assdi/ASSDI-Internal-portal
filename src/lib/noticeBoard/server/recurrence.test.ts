import { describe, expect, it } from "vitest";
import { NoticeBoardError } from "./errors";
import { expandRecurrence, isValidDateKey, keyDayDiff, normalizeRecurrence } from "./recurrence";

describe("expandRecurrence — weekly", () => {
    it("defaults to the start date's weekday, every week, inclusive until", () => {
        // 2026-12-14 is a Monday
        expect(expandRecurrence("2026-12-14", { frequency: "weekly", interval: 1, untilDate: "2027-01-04" })).toEqual([
            "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04",
        ]);
    });

    it("handles several weekdays and skips days before start in the first week", () => {
        // Wed 2026-12-16 start; Mon(1) + Wed(3)
        expect(expandRecurrence("2026-12-16", { frequency: "weekly", interval: 1, weekdays: [1, 3], untilDate: "2026-12-23" })).toEqual([
            "2026-12-16", "2026-12-21", "2026-12-23",
        ]);
    });

    it("respects the interval (every 2nd week, counted from the start week)", () => {
        expect(expandRecurrence("2026-12-14", { frequency: "weekly", interval: 2, weekdays: [1, 4], untilDate: "2027-01-15" })).toEqual([
            "2026-12-14", "2026-12-17", "2026-12-28", "2026-12-31", "2027-01-11", "2027-01-14",
        ]);
    });

    it("throws 400 when nothing falls in the range", () => {
        expect(() => expandRecurrence("2026-12-14", { frequency: "weekly", interval: 1, weekdays: [5], untilDate: "2026-12-16" })).toThrow(NoticeBoardError);
    });

    it("throws 400 above 120 occurrences", () => {
        try {
            expandRecurrence("2026-01-01", { frequency: "weekly", interval: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], untilDate: "2026-12-31" });
            throw new Error("expected throw");
        } catch (e) {
            expect(e).toBeInstanceOf(NoticeBoardError);
            expect((e as NoticeBoardError).status).toBe(400);
        }
    });

    it("allows exactly 120 occurrences", () => {
        const until = "2026-04-30"; // Jan 1 .. Apr 30 = 120 days
        expect(expandRecurrence("2026-01-01", { frequency: "weekly", interval: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], untilDate: until })).toHaveLength(120);
    });
});

describe("expandRecurrence — monthly", () => {
    it("clamps day 31 to the month length", () => {
        expect(expandRecurrence("2027-01-31", { frequency: "monthly", interval: 1, untilDate: "2027-05-31" })).toEqual([
            "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31",
        ]);
    });

    it("leap year February", () => {
        expect(expandRecurrence("2028-01-30", { frequency: "monthly", interval: 1, untilDate: "2028-03-01" })).toEqual(["2028-01-30", "2028-02-29"]);
    });

    it("interval and explicit monthDay; earlier day in start month is skipped", () => {
        expect(expandRecurrence("2026-12-20", { frequency: "monthly", interval: 2, monthDay: 5, untilDate: "2027-06-30" })).toEqual([
            "2027-02-05", "2027-04-05", "2027-06-05",
        ]);
    });

    it("crosses year boundaries", () => {
        expect(expandRecurrence("2026-11-15", { frequency: "monthly", interval: 1, untilDate: "2027-01-15" })).toEqual([
            "2026-11-15", "2026-12-15", "2027-01-15",
        ]);
    });
});

describe("validation", () => {
    it("rejects until before start and spans over 366 days", () => {
        expect(() => normalizeRecurrence("2026-12-14", { frequency: "weekly", interval: 1, untilDate: "2026-12-13" })).toThrow(NoticeBoardError);
        expect(() => normalizeRecurrence("2026-01-01", { frequency: "monthly", interval: 1, untilDate: "2027-01-03" })).toThrow(NoticeBoardError);
        expect(() => normalizeRecurrence("2026-01-01", { frequency: "monthly", interval: 1, untilDate: "2027-01-02" })).not.toThrow();
    });

    it("rejects bad weekdays / interval", () => {
        expect(() => normalizeRecurrence("2026-12-14", { frequency: "weekly", interval: 0, untilDate: "2026-12-30" })).toThrow();
        expect(() => normalizeRecurrence("2026-12-14", { frequency: "weekly", interval: 1, weekdays: [7], untilDate: "2026-12-30" })).toThrow();
    });

    it("date helpers", () => {
        expect(isValidDateKey("2026-02-30")).toBe(false);
        expect(isValidDateKey("2026-02-28")).toBe(true);
        expect(keyDayDiff("2026-12-31", "2027-01-02")).toBe(2);
    });
});
