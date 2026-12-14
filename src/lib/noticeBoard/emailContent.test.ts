import { describe, expect, it } from "vitest";
import {
    actionItemsTable,
    buildCancelledMail,
    buildCreatedMail,
    buildDeletedMail,
    buildMinutesMail,
    buildReminderMail,
    buildRescheduledMail,
    buildTimelineSummaryMail,
    emailSafeHtml,
    htmlToText,
    noticeDedupeKey,
    richOrPlain,
    type MailEvent,
} from "./emailContent";
import { bnRange } from "./time";

const common = { courseName: "Test Course", eventUrl: "https://demo.example.com/dashboard/notice-board?event=e1", actorName: "Rahim" };

function ev(over: Partial<MailEvent> = {}): MailEvent {
    return {
        id: "e1",
        title: "Staff meeting",
        description: "<p>Agenda <strong>items</strong></p><script>alert(1)</script>",
        startAt: new Date("2026-12-20T04:00:00Z"),
        endAt: new Date("2026-12-20T07:00:00Z"),
        allDay: false,
        location: "Room 2",
        onlineLink: "https://meet.example.com/abc",
        priority: "normal",
        status: "scheduled",
        cancelReason: null,
        sequence: 0,
        categoryName: "মিটিং",
        categoryIcon: "🗓️",
        batchNames: ["Batch 7", "Batch 8"],
        assigneeNames: ["Karim"],
        ...over,
    };
}

describe("sanitizing", () => {
    it("drops scripts, event handlers and unsafe links", () => {
        const out = emailSafeHtml('<p onclick="x()">Hi</p><script>bad()</script><a href="javascript:alert(1)">x</a><img src="a.png">');
        expect(out).not.toMatch(/script|onclick|javascript|<img/i);
        expect(out).toContain("<p>Hi</p>");
    });
    it("keeps http links with safe attributes", () => {
        expect(emailSafeHtml('<a href="https://x.org" style="color:red">x</a>')).toBe(
            '<a href="https://x.org" target="_blank" rel="noopener noreferrer">x</a>',
        );
    });
    it("escapes plain text and keeps line breaks", () => {
        expect(richOrPlain("a < b\nnext")).toBe('<p style="margin:0 0 12px;">a &lt; b<br>next</p>');
        expect(richOrPlain("   ")).toBe("");
    });
    it("converts html to text for calendars", () => {
        expect(htmlToText("<p>One &amp; two</p><ul><li>a</li><li>b</li></ul>")).toBe("One & two\n• a\n• b");
    });
});

describe("mail builders", () => {
    it("created: Bangla subject with range, details, safe description and link", () => {
        const e = ev();
        const mail = buildCreatedMail(e, common);
        expect(mail.subject).toBe(`নতুন প্রোগ্রাম: Staff meeting — ${bnRange(e)}`);
        expect(mail.html).toContain("Room 2");
        expect(mail.html).toContain("Batch 7, Batch 8");
        expect(mail.html).toContain("Karim");
        expect(mail.html).toContain("https://meet.example.com/abc");
        expect(mail.html).toContain(common.eventUrl);
        expect(mail.html).toContain("<strong>items</strong>");
        expect(mail.html).not.toContain("<script>");
    });
    it("created: urgent prefix, series count, title escaped", () => {
        const mail = buildCreatedMail(ev({ priority: "urgent", title: "<b>x</b>" }), { ...common, occurrenceCount: 4 });
        expect(mail.subject.startsWith("[জরুরি] নতুন প্রোগ্রাম:")).toBe(true);
        expect(mail.html).toContain("৪টি সেশন");
        expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    });
    it("ignores non-http online links", () => {
        const mail = buildCreatedMail(ev({ onlineLink: "javascript:alert(1)" }), common);
        expect(mail.html).not.toContain("javascript:");
    });
    it("rescheduled: shows old and new time", () => {
        const previous = { startAt: new Date("2026-12-19T04:00:00Z"), endAt: null, allDay: false };
        const mail = buildRescheduledMail(ev(), previous, common);
        expect(mail.subject).toBe("সময় পরিবর্তন: Staff meeting");
        expect(mail.html).toContain(bnRange(previous));
        expect(mail.html).toContain(bnRange(ev()));
        expect(mail.html).toContain("→");
    });
    it("cancelled: shows the reason", () => {
        const mail = buildCancelledMail(ev({ status: "cancelled", cancelReason: "Hartal <today>" }), common);
        expect(mail.subject).toBe("বাতিল: Staff meeting");
        expect(mail.html).toContain("Hartal &lt;today&gt;");
    });
    it("reminder subject", () => {
        expect(buildReminderMail(ev(), common).subject).toBe("রিমাইন্ডার: Staff meeting — ১ ঘণ্টা পর শুরু");
    });
    it("minutes: discussion, decisions and action items table", () => {
        const mail = buildMinutesMail(
            ev(),
            {
                discussion: "Talked about exams",
                decisions: "<p>Exam on <em>Sunday</em></p>",
                recordedByName: "Rahim",
                actionItems: [
                    { task: "Book hall", assigneeName: "Karim", dueDate: new Date("2026-12-24T00:00:00Z") },
                    { task: "Print papers", assigneeName: null, dueDate: null },
                ],
            },
            common,
        );
        expect(mail.subject).toBe("মিটিং মিনিটস: Staff meeting");
        expect(mail.html).toContain("Talked about exams");
        expect(mail.html).toContain("<em>Sunday</em>");
        expect(mail.html).toContain("Book hall");
        expect(mail.html).toContain("২৪ ডিসেম্বর ২০২৬");
        expect(mail.html).toContain("Print papers");
    });
    it("action item table is empty without items", () => {
        expect(actionItemsTable([])).toBe("");
    });
});

describe("dedupe keys", () => {
    it("include kind, event, sequence and optional stamp", () => {
        expect(noticeDedupeKey("created", "e1", 0)).toBe("notice_created:e1:0");
        expect(noticeDedupeKey("minutes", "e1", 2, 1234)).toBe("notice_minutes:e1:2:1234");
        expect(noticeDedupeKey("reminder", "e1", 3)).toBe("notice_reminder:e1:3");
    });
});

describe("timeline summary mail", () => {
    const steps = [
        ev({ id: "v", title: "Batch 9 — ভাইভা", startAt: new Date("2026-12-29T04:00:00Z"), endAt: null, batchNames: ["Batch 9"] }),
        ev({ id: "a", title: "Batch 9 — আবেদন", allDay: true, startAt: new Date("2026-12-12T18:00:00Z"), endAt: new Date("2026-12-26T18:00:00Z"), batchNames: ["Batch 9"] }),
        ev({ id: "x", title: "Batch 9 — অনলাইন <পরীক্ষা>", startAt: new Date("2026-12-28T04:00:00Z"), endAt: null, batchNames: ["Batch 9"] }),
    ];

    it("lists every program once, in time order, in a single mail", () => {
        const mail = buildTimelineSummaryMail(steps, { ...common, templateName: "ডিফল্ট" });
        expect(mail.subject).toBe("নতুন ব্যাচ টাইমলাইন: Batch 9 — ৩টি প্রোগ্রাম");
        const iA = mail.html.indexOf("আবেদন");
        const iX = mail.html.indexOf("অনলাইন");
        const iV = mail.html.indexOf("ভাইভা");
        expect(iA).toBeGreaterThan(-1);
        expect(iA).toBeLessThan(iX);
        expect(iX).toBeLessThan(iV);
        expect(mail.html).toContain("&lt;পরীক্ষা&gt;"); // titles are escaped
        expect(mail.html).toContain("ডিফল্ট");
    });

    it("groups by batch when several batches were chosen", () => {
        const two = [...steps, ev({ id: "b", title: "Batch 10 — আবেদন", batchNames: ["Batch 10"] })];
        const mail = buildTimelineSummaryMail(two, common);
        expect(mail.subject).toBe("নতুন ব্যাচ টাইমলাইন: Batch 9, Batch 10 — ৪টি প্রোগ্রাম");
        expect(mail.html).toMatch(/<h3[^>]*>Batch 10<\/h3>/);
    });

    it("has its own dedupe key kind", () => {
        expect(noticeDedupeKey("timeline", "a", 0, 3)).toBe("notice_timeline:a:0:3");
    });
});

describe("deleted mail", () => {
    it("tells recipients a single deleted program is cancelled", () => {
        const mail = buildDeletedMail([ev()], common);
        expect(mail.subject).toBe(`বাতিল: Staff meeting — ${bnRange(ev())}`);
        expect(mail.html).toContain("আর অনুষ্ঠিত হবে না");
        expect(mail.html).toContain("Rahim");
    });

    it("lists every occurrence of a deleted series in one mail", () => {
        const a = ev({ id: "a", startAt: new Date("2027-01-03T04:00:00Z"), endAt: null });
        const b = ev({ id: "b", startAt: new Date("2027-01-10T04:00:00Z"), endAt: null });
        const mail = buildDeletedMail([b, a], common);
        expect(mail.subject).toBe("বাতিল: Staff meeting — ২টি সেশন");
        expect(mail.html.indexOf("৩ জানুয়ারি")).toBeLessThan(mail.html.indexOf("১০ জানুয়ারি"));
    });
});
