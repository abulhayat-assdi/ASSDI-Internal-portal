import { describe, expect, it } from "vitest";
import { buildIcsBundle, buildIcs, escapeIcsText, foldIcsLine, htmlToPlainText } from "./ics";
import { fromDhaka } from "./time";

const now = new Date("2026-12-13T10:00:00.000Z");
const unfold = (s: string) => s.replace(/\r\n /g, "");

describe("buildIcs", () => {
    it("timed event uses UTC instants and CRLF", () => {
        const ics = buildIcs({
            uid: "ev1@notice-board",
            sequence: 2,
            method: "REQUEST",
            title: "Staff meeting",
            startAt: fromDhaka("2026-12-20", "10:00"),
            endAt: fromDhaka("2026-12-20", "11:30"),
            allDay: false,
            now,
        });
        expect(ics.endsWith("\r\n")).toBe(true);
        expect(ics.split("\r\n").every((l) => !l.includes("\n"))).toBe(true);
        expect(ics).toContain("METHOD:REQUEST");
        expect(ics).toContain("UID:ev1@notice-board");
        expect(ics).toContain("SEQUENCE:2");
        expect(ics).toContain("DTSTAMP:20261213T100000Z");
        expect(ics).toContain("DTSTART:20261220T040000Z");
        expect(ics).toContain("DTEND:20261220T053000Z");
    });

    it("timed without end lasts one hour", () => {
        const ics = buildIcs({ uid: "x", sequence: 0, method: "PUBLISH", title: "t", startAt: fromDhaka("2026-12-20", "10:00"), endAt: null, allDay: false, now });
        expect(ics).toContain("DTEND:20261220T050000Z");
    });

    it("all-day uses VALUE=DATE with exclusive end the day after the last Dhaka day", () => {
        const single = buildIcs({ uid: "x", sequence: 0, method: "PUBLISH", title: "t", startAt: fromDhaka("2026-12-31"), endAt: null, allDay: true, now });
        expect(single).toContain("DTSTART;VALUE=DATE:20261231");
        expect(single).toContain("DTEND;VALUE=DATE:20270101");
        const multi = buildIcs({ uid: "x", sequence: 0, method: "PUBLISH", title: "t", startAt: fromDhaka("2026-12-01"), endAt: fromDhaka("2026-12-15"), allDay: true, now });
        expect(multi).toContain("DTSTART;VALUE=DATE:20261201");
        expect(multi).toContain("DTEND;VALUE=DATE:20261216");
    });

    it("CANCEL sets STATUS:CANCELLED; organizer + escaping", () => {
        const ics = buildIcs({
            uid: "ev@host.example",
            sequence: 1,
            method: "CANCEL",
            title: "A, B; C\\D",
            description: "line1\nline2",
            location: "Room 1, Floor 2",
            url: "https://example.com/x",
            startAt: fromDhaka("2026-12-20", "10:00"),
            endAt: null,
            allDay: false,
            organizerName: "Admin; Office",
            now,
        });
        expect(ics).toContain("STATUS:CANCELLED");
        expect(ics).toContain("SUMMARY:A\\, B\\; C\\\\D");
        expect(ics).toContain("DESCRIPTION:line1\\nline2");
        expect(ics).toContain("LOCATION:Room 1\\, Floor 2");
        expect(ics).toContain('ORGANIZER;CN="Admin; Office":mailto:noreply@host.example');
    });

    it("folds long Bangla lines at 75 octets without splitting characters", () => {
        const title = "স্টাফ মিটিং ".repeat(20);
        const ics = buildIcs({ uid: "x", sequence: 0, method: "PUBLISH", title, startAt: fromDhaka("2026-12-20"), endAt: null, allDay: true, now });
        const enc = new TextEncoder();
        for (const line of ics.split("\r\n")) expect(enc.encode(line).length).toBeLessThanOrEqual(75);
        expect(unfold(ics)).toContain(`SUMMARY:${escapeIcsText(title)}`);
    });
});

describe("helpers", () => {
    it("foldIcsLine keeps short lines", () => {
        expect(foldIcsLine("SUMMARY:short")).toBe("SUMMARY:short");
        const long = "X".repeat(200);
        const folded = foldIcsLine(long);
        expect(folded.split("\r\n ")[0]).toHaveLength(75);
        expect(folded.replace(/\r\n /g, "")).toBe(long);
    });

    it("htmlToPlainText", () => {
        expect(htmlToPlainText("<p>Hello &amp; welcome</p><ul><li>one</li><li>two</li></ul>")).toBe("Hello & welcome\n• one\n• two");
        expect(htmlToPlainText(null)).toBe("");
    });
});

describe("buildIcsBundle", () => {
    it("puts every session in one PUBLISH calendar, each with its own UID", () => {
        const base = { sequence: 0, title: "Weekly", description: "", location: "", url: "", endAt: null, allDay: false };
        const ics = buildIcsBundle([
            { ...base, uid: "a@notice-board", startAt: new Date("2027-01-03T04:00:00Z") },
            { ...base, uid: "b@notice-board", startAt: new Date("2027-01-10T04:00:00Z") },
        ]);
        expect(ics.match(/BEGIN:VCALENDAR/g)).toHaveLength(1);
        expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
        expect(ics).toContain("METHOD:PUBLISH");
        expect(ics).toContain("UID:a@notice-board");
        expect(ics).toContain("UID:b@notice-board");
        expect(ics).toContain("DTSTART:20270110T040000Z");
    });
});
