import { describe, expect, it } from "vitest";
import {
    actionItemsTable,
    buildCancelledMail,
    buildCreatedMail,
    buildMinutesMail,
    buildReminderMail,
    buildRescheduledMail,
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
