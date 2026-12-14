import { describe, expect, it } from "vitest";
import { NoticeBoardError } from "./errors";
import { diffFields, fillBatchTitle, matchesScope, rangesOverlap, resolveTimeRange, sameRange, scopeOf, sortForScope, timeFieldsOf } from "./timeInput";
import { parseBody, createEventSchema, updateEventSchema } from "./schemas";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

describe("resolveTimeRange", () => {
    it("all-day single day", () => {
        const r = resolveTimeRange({ startDate: "2026-12-20" });
        expect(r.allDay).toBe(true);
        expect(iso(r.startAt)).toBe("2026-12-19T18:00:00.000Z");
        expect(r.endAt).toBeNull();
    });

    it("all-day multi day stores Dhaka midnight of the last day", () => {
        const r = resolveTimeRange({ startDate: "2026-12-01", endDate: "2026-12-15", endTime: "10:00" });
        expect(r.allDay).toBe(true);
        expect(iso(r.endAt)).toBe("2026-12-14T18:00:00.000Z");
    });

    it("timed with end", () => {
        const r = resolveTimeRange({ startDate: "2026-12-20", startTime: "10:00", endTime: "13:00" });
        expect(r.allDay).toBe(false);
        expect(iso(r.startAt)).toBe("2026-12-20T04:00:00.000Z");
        expect(iso(r.endAt)).toBe("2026-12-20T07:00:00.000Z");
    });

    it("rejects end before start", () => {
        expect(() => resolveTimeRange({ startDate: "2026-12-20", startTime: "10:00", endTime: "09:00" })).toThrow(NoticeBoardError);
        expect(() => resolveTimeRange({ startDate: "2026-12-20", endDate: "2026-12-19" })).toThrow(NoticeBoardError);
    });

    it("multi-day timed needs an end time", () => {
        expect(() => resolveTimeRange({ startDate: "2026-12-20", startTime: "10:00", endDate: "2026-12-21" })).toThrow(NoticeBoardError);
    });

    it("round-trips through timeFieldsOf", () => {
        for (const f of [
            { startDate: "2026-12-20", startTime: null, endDate: null, endTime: null },
            { startDate: "2026-12-01", startTime: null, endDate: "2026-12-15", endTime: null },
            { startDate: "2026-12-20", startTime: "23:30", endDate: "2026-12-21", endTime: "01:00" },
        ]) {
            const r = resolveTimeRange(f);
            expect(timeFieldsOf(r)).toEqual(f);
            expect(sameRange(r, resolveTimeRange(timeFieldsOf(r)))).toBe(true);
        }
    });
});

describe("scope", () => {
    const now = new Date("2026-12-20T06:00:00.000Z"); // 12:00 Dhaka, 20 Dec
    const ev = (startDate: string, opts: { startTime?: string; endDate?: string; endTime?: string; status?: string; pinned?: boolean } = {}) => ({
        ...resolveTimeRange({ startDate, startTime: opts.startTime, endDate: opts.endDate, endTime: opts.endTime }),
        status: opts.status ?? "scheduled",
        pinned: opts.pinned ?? false,
    });

    it("classifies upcoming / ongoing / finished", () => {
        expect(scopeOf(ev("2026-12-21"), now)).toBe("upcoming");
        expect(scopeOf(ev("2026-12-20"), now)).toBe("ongoing"); // all-day today
        expect(scopeOf(ev("2026-12-20", { startTime: "13:00" }), now)).toBe("upcoming");
        expect(scopeOf(ev("2026-12-20", { startTime: "10:00" }), now)).toBe("finished"); // open end = 1h
        expect(scopeOf(ev("2026-12-20", { startTime: "10:00", endTime: "14:00" }), now)).toBe("ongoing");
        expect(scopeOf(ev("2026-12-10", { endDate: "2026-12-25" }), now)).toBe("ongoing");
        expect(scopeOf(ev("2026-12-19"), now)).toBe("finished");
    });

    it("completed/cancelled are always finished", () => {
        expect(scopeOf(ev("2026-12-25", { status: "cancelled" }), now)).toBe("finished");
        expect(matchesScope(ev("2026-12-25", { status: "completed" }), "upcoming", now)).toBe(false);
        expect(matchesScope(ev("2026-12-25", { status: "completed" }), "all", now)).toBe(true);
    });

    it("sorts pinned first, then by start (desc for finished)", () => {
        const a = { ...ev("2026-12-22"), id: "a" };
        const b = { ...ev("2026-12-21"), id: "b" };
        const c = { ...ev("2026-12-25", { pinned: true }), id: "c" };
        expect(sortForScope([a, b, c], "upcoming").map((x) => x.id)).toEqual(["c", "b", "a"]);
        expect(sortForScope([a, b, c], "finished").map((x) => x.id)).toEqual(["c", "a", "b"]);
    });

    it("overlap", () => {
        expect(rangesOverlap(ev("2026-12-20"), ev("2026-12-20", { startTime: "10:00" }))).toBe(true);
        expect(rangesOverlap(ev("2026-12-20", { startTime: "10:00", endTime: "11:00" }), ev("2026-12-20", { startTime: "11:00" }))).toBe(false);
        expect(rangesOverlap(ev("2026-12-19"), ev("2026-12-20"))).toBe(false);
    });
});

describe("helpers", () => {
    it("diffFields reports only changes", () => {
        expect(diffFields({ a: 1, b: "x", c: null }, { a: 1, b: "y", c: undefined })).toEqual({ b: { from: "x", to: "y" } });
    });

    it("fillBatchTitle", () => {
        expect(fillBatchTitle("{batch} ভাইভা ({BATCH})", "Batch 12")).toBe("Batch 12 ভাইভা (Batch 12)");
    });

    it("parseBody maps zod errors to Bangla 400", () => {
        try {
            parseBody(createEventSchema, { title: "", categoryId: "c", startDate: "2026-12-20" });
            throw new Error("expected throw");
        } catch (e) {
            expect(e).toBeInstanceOf(NoticeBoardError);
            expect((e as NoticeBoardError).status).toBe(400);
            expect((e as Error).message).toBe("Enter a title.");
        }
        const ok = parseBody(createEventSchema, { title: " T ", categoryId: "c", startDate: "2026-12-20", startTime: "" });
        expect(ok.title).toBe("T");
        expect(ok.startTime).toBeNull();
        const patch = parseBody(updateEventSchema, { applyToSeries: "following", endTime: null });
        expect(patch.applyToSeries).toBe("following");
        expect(patch.title).toBeUndefined();
        expect(() => parseBody(createEventSchema, { title: "x", categoryId: "c", startDate: "2026-12-20", onlineLink: "javascript:alert(1)" })).toThrow(NoticeBoardError);
    });
});
