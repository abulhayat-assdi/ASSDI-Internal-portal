/**
 * Form types. Every category has a `kind`; the kind decides which fields a
 * program of that category has in the form, on the card and in the drawer.
 * Shared by server and client — keep it free of server-only imports.
 *
 * `onlineLink` (DB column) holds whatever link the kind asks for: the
 * application form, the exam link, the result page or the meeting link.
 */

export const NOTICE_KINDS = ["application", "meeting", "exam", "event", "result", "holiday", "notice"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/**
 * How the "When" section works:
 *  - window:    Opens (date, optional time) → Closes (date, optional time). Both dates required. (application)
 *  - session:   Date + start time + end time; may run over several days. (meeting, exam, event)
 *  - dateRange: From date → To date, all day, no times. (holiday)
 *  - date:      One date, time optional. (result, notice)
 */
export type KindTiming = "window" | "session" | "dateRange" | "date";

export interface KindConfig {
    kind: NoticeKind;
    label: string;
    /** One line shown when picking the form type of a category. */
    hint: string;
    timing: KindTiming;
    /** The link field and its label, or null when the kind has no link. */
    link: { label: string; placeholder: string } | null;
    location: boolean;
    responsible: boolean;
    priority: boolean;
    repeat: boolean;
    /** Complete / Cancel / minutes / action items. */
    meetingActions: boolean;
}

export const KIND_CONFIG: Record<NoticeKind, KindConfig> = {
    application: {
        kind: "application",
        label: "Application",
        hint: "Opens and closes on set dates, with an application link.",
        timing: "window",
        link: { label: "Application link", placeholder: "https://forms.gle/…" },
        location: false,
        responsible: false,
        priority: false,
        repeat: false,
        meetingActions: false,
    },
    meeting: {
        kind: "meeting",
        label: "Meeting",
        hint: "Date and time, place or meeting link, people responsible; can repeat; minutes after.",
        timing: "session",
        link: { label: "Meeting link", placeholder: "https://meet.google.com/…" },
        location: true,
        responsible: true,
        priority: true,
        repeat: true,
        meetingActions: true,
    },
    exam: {
        kind: "exam",
        label: "Exam",
        hint: "Date and time, exam link and/or venue, people responsible.",
        timing: "session",
        link: { label: "Exam link", placeholder: "https://…" },
        location: true,
        responsible: true,
        priority: false,
        repeat: false,
        meetingActions: false,
    },
    event: {
        kind: "event",
        label: "Event",
        hint: "Viva, orientation, class start, program — date and time, venue or online link.",
        timing: "session",
        link: { label: "Online link", placeholder: "https://meet.google.com/…" },
        location: true,
        responsible: true,
        priority: false,
        repeat: false,
        meetingActions: false,
    },
    result: {
        kind: "result",
        label: "Result",
        hint: "Publication date and a link to the results.",
        timing: "date",
        link: { label: "Result link", placeholder: "https://…" },
        location: false,
        responsible: false,
        priority: false,
        repeat: false,
        meetingActions: false,
    },
    holiday: {
        kind: "holiday",
        label: "Holiday",
        hint: "From and to dates only.",
        timing: "dateRange",
        link: null,
        location: false,
        responsible: false,
        priority: false,
        repeat: false,
        meetingActions: false,
    },
    notice: {
        kind: "notice",
        label: "Notice",
        hint: "A dated notice with a description, files and priority.",
        timing: "date",
        link: null,
        location: false,
        responsible: false,
        priority: true,
        repeat: false,
        meetingActions: false,
    },
};

export function isNoticeKind(value: unknown): value is NoticeKind {
    return typeof value === "string" && (NOTICE_KINDS as readonly string[]).includes(value);
}

/** Config for a category's kind; unknown values fall back to "event". */
export function kindConfig(kind: string | null | undefined): KindConfig {
    return isNoticeKind(kind) ? KIND_CONFIG[kind] : KIND_CONFIG.event;
}
