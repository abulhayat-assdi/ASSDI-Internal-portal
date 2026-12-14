import { describe, expect, it } from "vitest";
import { bnPhaseLabel, bnRange, dhakaDateKey, effectiveEnd, fromDhaka, timePhase } from "./time";

describe("Dhaka conversion", () => {
    it("maps Dhaka wall clock to UTC (+06:00)", () => {
        expect(fromDhaka("2026-12-20", "10:00").toISOString()).toBe("2026-12-20T04:00:00.000Z");
        expect(fromDhaka("2026-12-20").toISOString()).toBe("2026-12-19T18:00:00.000Z");
    });
    it("uses the Dhaka day, not the UTC day", () => {
        expect(dhakaDateKey(new Date("2026-12-19T19:30:00Z"))).toBe("2026-12-20");
    });
    it("rejects malformed dates", () => {
        expect(() => fromDhaka("20-12-2026")).toThrow();
    });
});

describe("timePhase", () => {
    // Application window 10–17 Dec, all-day.
    const window = { startAt: fromDhaka("2026-12-10"), endAt: fromDhaka("2026-12-17"), allDay: true };

    it("is ongoing until the end of its last day, counting days left", () => {
        expect(timePhase(window, fromDhaka("2026-12-13", "09:00"))).toEqual({ phase: "ongoing", daysUntilStart: null, daysLeft: 4 });
        expect(timePhase(window, fromDhaka("2026-12-17", "23:59")).daysLeft).toBe(0);
        expect(timePhase(window, fromDhaka("2026-12-18", "00:00")).phase).toBe("finished");
    });

    it("counts Dhaka days until an upcoming program", () => {
        const viva = { startAt: fromDhaka("2026-12-20", "10:00"), endAt: fromDhaka("2026-12-20", "13:00"), allDay: false };
        expect(timePhase(viva, fromDhaka("2026-12-13", "23:00"))).toMatchObject({ phase: "upcoming", daysUntilStart: 7 });
        expect(bnPhaseLabel(timePhase(viva, fromDhaka("2026-12-20", "08:00")))).toBe("আজ");
        expect(timePhase(viva, fromDhaka("2026-12-20", "11:00")).phase).toBe("ongoing");
        expect(timePhase(viva, fromDhaka("2026-12-20", "13:00")).phase).toBe("finished");
    });

    it("treats a timed program with no end as one hour long", () => {
        const meeting = { startAt: fromDhaka("2026-12-20", "15:00"), endAt: null, allDay: false };
        expect(effectiveEnd(meeting).toISOString()).toBe(fromDhaka("2026-12-20", "16:00").toISOString());
    });
});

describe("bnRange", () => {
    it("formats all-day ranges and timed programs in Bangla", () => {
        expect(bnRange({ startAt: fromDhaka("2026-12-10"), endAt: fromDhaka("2026-12-17"), allDay: true })).toBe("১০ ডিসেম্বর – ১৭ ডিসেম্বর");
        expect(bnRange({ startAt: fromDhaka("2026-12-20", "10:00"), endAt: fromDhaka("2026-12-20", "13:00"), allDay: false }))
            .toBe("২০ ডিসেম্বর, সকাল ১০:০০ – দুপুর ১:০০");
    });
});

describe("English formatting", () => {
    it("formats ranges and phases in English", async () => {
        const { enRange, enPhaseLabel } = await import("./time");
        expect(enRange({ startAt: fromDhaka("2026-12-10"), endAt: fromDhaka("2026-12-17"), allDay: true })).toBe("10 Dec – 17 Dec");
        expect(enRange({ startAt: fromDhaka("2026-12-20", "10:00"), endAt: fromDhaka("2026-12-20", "13:00"), allDay: false })).toBe("20 Dec, 10:00 AM – 1:00 PM");
        expect(enRange({ startAt: fromDhaka("2026-12-20", "00:30"), endAt: null, allDay: false })).toBe("20 Dec, 12:30 AM");
        expect(enPhaseLabel({ phase: "upcoming", daysUntilStart: 7, daysLeft: null })).toBe("In 7 days");
        expect(enPhaseLabel({ phase: "ongoing", daysUntilStart: null, daysLeft: 1 })).toBe("Ongoing · 1 day left");
    });
});
