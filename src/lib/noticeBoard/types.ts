/**
 * Notice board API contract — shared by the route handlers (src/app/api/dashboard/notice-board/**)
 * and the UI (src/components/noticeBoard/**). Dates travel as ISO strings.
 *
 * ROUTES (all staff-only: teacher/admin/super_admin with a courseId; students → 403)
 *   GET    /api/dashboard/notice-board/events?from&to&categoryId&batchId&q&scope=upcoming|ongoing|finished|all&mine=1
 *            → { events: NoticeEventDTO[] }        (view; sorted pinned-first then startAt)
 *   POST   /api/dashboard/notice-board/events                 body NoticeEventInput → { event }        [manage]
 *            (with input.recurrence → creates the series' occurrences → { event, created: number })
 *   GET    /api/dashboard/notice-board/events/:id             → { event: NoticeEventDetailDTO }
 *   PATCH  /api/dashboard/notice-board/events/:id             body Partial<NoticeEventInput> & { applyToSeries?: "this"|"following" } → { event }   [manage]
 *            ("Adjust"; a time change bumps sequence, clears reminderSentAt, emails recipients if emailEnabled)
 *   DELETE /api/dashboard/notice-board/events/:id?series=this|following                                     [manage]
 *   POST   /api/dashboard/notice-board/events/:id/pin         body { pinned }                                [manage]
 *   POST   /api/dashboard/notice-board/events/:id/duplicate   → { event }  (copy, title + " (copy)")          [manage]
 *   POST   /api/dashboard/notice-board/events/:id/complete    body CompleteMeetingInput → { event }          [manage; meeting categories only]
 *   POST   /api/dashboard/notice-board/events/:id/cancel      body { reason } → { event }                    [manage; meeting categories only]
 *   POST   /api/dashboard/notice-board/events/:id/reopen      → { event }                                    [manage]
 *   PUT    /api/dashboard/notice-board/events/:id/minutes     body MinutesInput → { event }                  [manage]
 *   PATCH  /api/dashboard/notice-board/action-items/:id       body { done } → { item }   [manage, or the item's assignee]
 *   GET    /api/dashboard/notice-board/my-tasks               → { items: ActionItemDTO[] (with eventTitle) }  (caller's open items)
 *   GET    /api/dashboard/notice-board/events/:id/ics         → text/calendar
 *   POST   /api/dashboard/notice-board/conflicts              body ConflictCheckInput → { conflicts: ConflictDTO[] } [manage]
 *   POST   /api/dashboard/notice-board/attachments            multipart file (≤10 MB; pdf/jpg/png/webp/doc/docx/xls/xlsx) → { attachment: UploadedFileDTO } [manage]
 *   GET    /api/dashboard/notice-board/attachments/:id        → file stream (staff only)
 *   GET    /api/dashboard/notice-board/categories?all=1       → { categories: NoticeCategoryDTO[] } (archived only with all=1)
 *   POST   /api/dashboard/notice-board/categories             body CategoryInput → { category }              [manage]
 *   PATCH  /api/dashboard/notice-board/categories/:id         body Partial<CategoryInput> & { archived? } → { category } [manage]
 *   POST   /api/dashboard/notice-board/categories/reorder     body { ids: string[] }                         [manage]
 *   GET    /api/dashboard/notice-board/templates              → { templates: TimelineTemplateDTO[] }
 *   POST   /api/dashboard/notice-board/templates              body TemplateInput → { template }              [manage]
 *   PATCH  /api/dashboard/notice-board/templates/:id          body Partial<TemplateInput> → { template }     [manage]
 *   DELETE /api/dashboard/notice-board/templates/:id                                                         [manage]
 *   POST   /api/dashboard/notice-board/templates/:id/apply    body ApplyTemplateInput → { events: NoticeEventDTO[] } [manage]
 *   GET    /api/dashboard/notice-board/staff                  → { staff: StaffDTO[] } (active course teachers+admins, for pickers)
 *   GET    /api/dashboard/notice-board/meta                   → { canManage, categories, batches: {id,name,status}[], me: {id} }
 *
 * Errors: { error: string } with a Bangla, user-facing message; 400 validation, 403 forbidden, 404, 409 conflict.
 */

import type { NoticeKind } from "./kinds";

export type NoticePriority = "normal" | "important" | "urgent";
export type NoticeStatus = "scheduled" | "completed" | "cancelled";
export type NoticeScope = "upcoming" | "ongoing" | "finished" | "all";

export interface NoticeCategoryDTO {
    id: string;
    name: string;
    color: string;
    icon: string;
    sortOrder: number;
    /** Form type — decides the program's fields (src/lib/noticeBoard/kinds.ts). */
    kind: NoticeKind;
    /** Same as kind === "meeting" (Complete / Cancel / minutes). */
    isMeeting: boolean;
    isSystem: boolean;
    archived: boolean;
}

export interface CategoryInput {
    name: string;
    color: string;
    icon: string;
    kind?: NoticeKind;
}

export interface StaffDTO {
    id: string;
    displayName: string;
    email: string;
    roleLabel: string; // "Admin" | "Teacher" | "Admin + Teacher" | "Super Admin"
}

export interface BatchRefDTO {
    id: string;
    name: string;
}

export interface UserRefDTO {
    id: string;
    displayName: string;
}

export interface AttachmentDTO {
    id: string;
    fileName: string;
    mimeType: string;
    size: number;
    url: string; // /api/dashboard/notice-board/attachments/:id
}

/** Returned by the upload endpoint before the event is saved. */
export interface UploadedFileDTO {
    fileName: string;
    storedPath: string;
    mimeType: string;
    size: number;
}

export interface SeriesDTO {
    id: string;
    frequency: "weekly" | "monthly";
    interval: number;
    weekdays: number[];
    monthDay: number | null;
    untilDate: string; // YYYY-MM-DD
}

export interface NoticeEventDTO {
    id: string;
    title: string;
    description: string; // sanitized HTML
    category: NoticeCategoryDTO;
    startAt: string;
    endAt: string | null;
    allDay: boolean;
    location: string;
    onlineLink: string;
    priority: NoticePriority;
    pinned: boolean;
    status: NoticeStatus;
    cancelReason: string | null;
    emailEnabled: boolean;
    sequence: number;
    seriesId: string | null;
    batches: BatchRefDTO[];
    assignees: UserRefDTO[];
    attachments: AttachmentDTO[];
    recipientCount: number;
    hasMinutes: boolean;
    openActionItems: number;
    createdByName: string;
    updatedByName: string;
    createdAt: string;
    updatedAt: string;
}

export interface HistoryEntryDTO {
    id: string;
    action: string;
    changes: Record<string, unknown>;
    actorName: string;
    createdAt: string;
}

export interface ActionItemDTO {
    id: string;
    eventId: string;
    eventTitle?: string;
    task: string;
    assignee: UserRefDTO | null;
    dueDate: string | null; // YYYY-MM-DD
    done: boolean;
    doneAt: string | null;
}

export interface MinutesDTO {
    discussion: string;
    decisions: string;
    recordedByName: string;
    emailedAt: string | null;
    updatedAt: string;
}

export interface NoticeEventDetailDTO extends NoticeEventDTO {
    recipients: UserRefDTO[]; // only populated for managers
    series: SeriesDTO | null;
    minutes: MinutesDTO | null;
    actionItems: ActionItemDTO[];
    history: HistoryEntryDTO[];
}

export interface RecurrenceInput {
    frequency: "weekly" | "monthly";
    interval: number; // ≥1
    weekdays?: number[]; // weekly, 0=Sun..6=Sat; defaults to the start date's weekday
    monthDay?: number; // monthly; defaults to the start date's day
    untilDate: string; // YYYY-MM-DD, inclusive, at most 366 days after start; max 120 occurrences
}

/** Wall-clock input in Asia/Dhaka; server converts with fromDhaka(). */
export interface NoticeEventInput {
    title: string;
    description?: string;
    categoryId: string;
    startDate: string; // YYYY-MM-DD
    startTime?: string | null; // HH:MM; omitted/null → all-day
    endDate?: string | null; // YYYY-MM-DD; omitted → same as start
    endTime?: string | null; // HH:MM
    location?: string;
    onlineLink?: string;
    priority?: NoticePriority;
    pinned?: boolean;
    batchIds?: string[];
    assigneeIds?: string[];
    emailEnabled?: boolean;
    recipientIds?: string[]; // used when emailEnabled; UI defaults to every staff id
    attachments?: UploadedFileDTO[]; // newly uploaded files to attach
    removeAttachmentIds?: string[]; // PATCH only
    recurrence?: RecurrenceInput | null; // POST only
}

export interface ActionItemInput {
    id?: string; // existing item to keep/update
    task: string;
    assigneeId?: string | null;
    dueDate?: string | null;
}

export interface MinutesInput {
    discussion: string;
    decisions: string;
    actionItems: ActionItemInput[];
    sendEmail?: boolean; // email minutes + action items to recipients (needs emailEnabled recipients)
}

export type CompleteMeetingInput = MinutesInput;

export interface ConflictCheckInput {
    excludeEventId?: string;
    startDate: string;
    startTime?: string | null;
    endDate?: string | null;
    endTime?: string | null;
    userIds: string[]; // assignees + recipients to check against staff leave
}

export interface ConflictDTO {
    kind: "overlap" | "leave";
    message: string; // Bangla, ready to show
    eventId?: string;
    userId?: string;
}

export interface TemplateStep {
    title: string; // may contain {batch}, replaced with the batch name
    categoryId: string;
    durationDays: number; // ≥1; 1 = single day
    startTime?: string | null;
    endTime?: string | null;
}

export interface TimelineTemplateDTO {
    id: string;
    name: string;
    steps: TemplateStep[];
}

export interface TemplateInput {
    name: string;
    steps: TemplateStep[];
}

export interface ApplyTemplateInput {
    batchIds: string[];
    /** One entry per template step, same order; a null entry skips that step. */
    steps: ({ startDate: string; endDate?: string | null; startTime?: string | null; endTime?: string | null; title?: string } | null)[];
    emailEnabled?: boolean;
    recipientIds?: string[];
}
