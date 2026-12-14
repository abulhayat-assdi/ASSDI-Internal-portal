import { describe, expect, it } from "vitest";
import { KIND_CONFIG, kindConfig } from "../kinds";
import { NoticeBoardError } from "./errors";
import { assertRepeatAllowed, normalizeForKind, normalizeTimeForKind, REPEAT_NOT_ALLOWED, WINDOW_NEEDS_CLOSE } from "./kindRules";

const full = { location: "Room 3", onlineLink: "https://meet.google.com/abc", priority: "urgent", assigneeIds: ["u1", "u2"] };

function thrown(fn: () => unknown): NoticeBoardError {
    try {
        fn();
    } catch (e) {
        expect(e).toBeInstanceOf(NoticeBoardError);
        return e as NoticeBoardError;
    }
    throw new Error("expected a throw");
}

describe("normalizeForKind", () => {
    it("meeting keeps every field", () => {
        expect(normalizeForKind(KIND_CONFIG.meeting, full)).toEqual(full);
    });

    it("application keeps only its link", () => {
        expect(normalizeForKind(KIND_CONFIG.application, full)).toEqual({
            location: "",
            onlineLink: full.onlineLink,
            priority: "normal",
            assigneeIds: [],
        });
    });

    it("exam/event keep location, link and assignees but not priority", () => {
        for (const k of ["exam", "event"] as const) {
            expect(normalizeForKind(KIND_CONFIG[k], full)).toEqual({ ...full, priority: "normal" });
        }
    });

    it("holiday clears everything", () => {
        expect(normalizeForKind(KIND_CONFIG.holiday, full)).toEqual({ location: "", onlineLink: "", priority: "normal", assigneeIds: [] });
    });

    it("notice keeps priority only", () => {
        expect(normalizeForKind(KIND_CONFIG.notice, full)).toEqual({ location: "", onlineLink: "", priority: "urgent", assigneeIds: [] });
    });

    it("result keeps its link only", () => {
        expect(normalizeForKind(KIND_CONFIG.result, full)).toEqual({ location: "", onlineLink: full.onlineLink, priority: "normal", assigneeIds: [] });
    });

    it("keeps extra keys untouched", () => {
        const out = normalizeForKind(KIND_CONFIG.holiday, { ...full, title: "Eid" });
        expect(out.title).toBe("Eid");
    });

    it("unknown kind falls back to event rules", () => {
        expect(normalizeForKind(kindConfig("bogus"), full)).toEqual({ ...full, priority: "normal" });
    });
});

describe("normalizeTimeForKind", () => {
    const timed = { startDate: "2026-12-20", startTime: "10:00", endDate: "2026-12-22", endTime: "13:00" };

    it("dateRange drops times", () => {
        expect(normalizeTimeForKind(KIND_CONFIG.holiday, timed)).toEqual({ ...timed, startTime: null, endTime: null });
    });

    it("session and date are unchanged", () => {
        expect(normalizeTimeForKind(KIND_CONFIG.meeting, timed)).toBe(timed);
        expect(normalizeTimeForKind(KIND_CONFIG.notice, timed)).toBe(timed);
        expect(normalizeTimeForKind(KIND_CONFIG.result, { startDate: "2026-12-20" })).toEqual({ startDate: "2026-12-20" });
    });

    it("window requires a closing date", () => {
        expect(normalizeTimeForKind(KIND_CONFIG.application, timed)).toBe(timed);
        const e = thrown(() => normalizeTimeForKind(KIND_CONFIG.application, { startDate: "2026-12-20", endDate: null }));
        expect(e.status).toBe(400);
        expect(e.message).toBe(WINDOW_NEEDS_CLOSE);
        expect(() => normalizeTimeForKind(KIND_CONFIG.application, { startDate: "2026-12-20" })).toThrow(WINDOW_NEEDS_CLOSE);
    });
});

describe("assertRepeatAllowed", () => {
    const rule = { frequency: "weekly", untilDate: "2027-01-31" };

    it("meeting can repeat", () => {
        expect(() => assertRepeatAllowed(KIND_CONFIG.meeting, rule)).not.toThrow();
    });

    it("other kinds refuse a recurrence with a 400", () => {
        for (const k of ["application", "exam", "event", "result", "holiday", "notice"] as const) {
            const e = thrown(() => assertRepeatAllowed(KIND_CONFIG[k], rule));
            expect(e.status).toBe(400);
            expect(e.message).toBe(REPEAT_NOT_ALLOWED);
        }
    });

    it("no recurrence is always fine", () => {
        expect(() => assertRepeatAllowed(KIND_CONFIG.holiday, null)).not.toThrow();
        expect(() => assertRepeatAllowed(KIND_CONFIG.holiday, undefined)).not.toThrow();
    });
});
