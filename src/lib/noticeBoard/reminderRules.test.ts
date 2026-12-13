import { describe, expect, it } from "vitest";
import { dueReminderWhere, isReminderDue, reminderDedupeKey, selectDueReminders, type ReminderCandidate } from "./reminderRules";

const now = new Date("2026-12-20T04:00:00Z"); // 10:00 Dhaka
const min = 60 * 1000;

function ev(over: Partial<ReminderCandidate> = {}): ReminderCandidate {
    return {
        id: "e1",
        emailEnabled: true,
        status: "scheduled",
        allDay: false,
        reminderSentAt: null,
        startAt: new Date(now.getTime() + 45 * min),
        ...over,
    };
}

describe("isReminderDue", () => {
    it("is due when the start is within the next hour", () => {
        expect(isReminderDue(ev(), now)).toBe(true);
        expect(isReminderDue(ev({ startAt: new Date(now.getTime() + 60 * min) }), now)).toBe(true);
    });
    it("catches a missed 60-minute mark as long as it has not started", () => {
        expect(isReminderDue(ev({ startAt: new Date(now.getTime() + 5 * min) }), now)).toBe(true);
        expect(isReminderDue(ev({ startAt: new Date(now.getTime() + 1000) }), now)).toBe(true);
    });
    it("never reminds at or after the start", () => {
        expect(isReminderDue(ev({ startAt: now }), now)).toBe(false);
        expect(isReminderDue(ev({ startAt: new Date(now.getTime() - min) }), now)).toBe(false);
    });
    it("is not due more than an hour ahead", () => {
        expect(isReminderDue(ev({ startAt: new Date(now.getTime() + 61 * min) }), now)).toBe(false);
    });
    it("skips email off, all-day, non-scheduled and already-reminded programs", () => {
        expect(isReminderDue(ev({ emailEnabled: false }), now)).toBe(false);
        expect(isReminderDue(ev({ allDay: true }), now)).toBe(false);
        expect(isReminderDue(ev({ status: "cancelled" }), now)).toBe(false);
        expect(isReminderDue(ev({ status: "completed" }), now)).toBe(false);
        expect(isReminderDue(ev({ reminderSentAt: new Date(now.getTime() - 5 * min) }), now)).toBe(false);
    });
});

describe("selectDueReminders", () => {
    it("filters and orders by start", () => {
        const list = [
            ev({ id: "late", startAt: new Date(now.getTime() + 50 * min) }),
            ev({ id: "past", startAt: new Date(now.getTime() - 10 * min) }),
            ev({ id: "soon", startAt: new Date(now.getTime() + 10 * min) }),
            ev({ id: "far", startAt: new Date(now.getTime() + 3 * 60 * min) }),
            ev({ id: "allday", allDay: true }),
        ];
        expect(selectDueReminders(list, now).map((e) => e.id)).toEqual(["soon", "late"]);
    });
});

describe("dueReminderWhere / dedupe key", () => {
    it("builds the matching query window", () => {
        const where = dueReminderWhere("c1", now);
        expect(where).toMatchObject({ courseId: "c1", emailEnabled: true, status: "scheduled", allDay: false, reminderSentAt: null });
        expect(where.startAt.gt).toEqual(now);
        expect(where.startAt.lte).toEqual(new Date(now.getTime() + 60 * min));
    });
    it("includes the sequence so a rescheduled program is reminded again", () => {
        expect(reminderDedupeKey("e1", 0)).toBe("notice_reminder:e1:0");
        expect(reminderDedupeKey("e1", 2)).not.toBe(reminderDedupeKey("e1", 1));
    });
});
