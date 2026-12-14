import "server-only";
import type { MeetingActionItem, NoticeCategory, Prisma } from "@prisma/client";
import type {
    ActionItemDTO, AttachmentDTO, HistoryEntryDTO, NoticeCategoryDTO, NoticeEventDTO, NoticeEventDetailDTO,
    NoticePriority, NoticeStatus, SeriesDTO, TemplateStep, TimelineTemplateDTO,
} from "../types";
import { kindConfig } from "../kinds";

/** Assignee / recipient links count only while the user is still active staff. */
const ACTIVE_STAFF_LINK = { user: { deletedAt: null, role: { in: ["teacher", "admin"] } } } satisfies Prisma.NoticeEventAssigneeWhereInput;

export const eventInclude = {
    category: true,
    batches: { include: { batch: { select: { id: true, name: true } } } },
    assignees: { where: ACTIVE_STAFF_LINK, include: { user: { select: { id: true, displayName: true } } } },
    attachments: { orderBy: { createdAt: "asc" } },
    minutes: { select: { id: true } },
    _count: { select: { recipients: { where: ACTIVE_STAFF_LINK }, actionItems: { where: { done: false } } } },
} satisfies Prisma.NoticeEventInclude;

export const eventDetailInclude = {
    ...eventInclude,
    recipients: { where: ACTIVE_STAFF_LINK, include: { user: { select: { id: true, displayName: true } } } },
    series: true,
    minutes: true,
    actionItems: {
        include: { assignee: { select: { id: true, displayName: true } } },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    },
    history: { orderBy: { createdAt: "desc" }, take: 200 },
} satisfies Prisma.NoticeEventInclude;

export type EventRow = Prisma.NoticeEventGetPayload<{ include: typeof eventInclude }>;
export type EventDetailRow = Prisma.NoticeEventGetPayload<{ include: typeof eventDetailInclude }>;

export function toCategoryDTO(c: NoticeCategory): NoticeCategoryDTO {
    return {
        id: c.id,
        name: c.name,
        color: c.color,
        icon: c.icon,
        sortOrder: c.sortOrder,
        kind: kindConfig(c.kind).kind,
        isMeeting: c.isMeeting,
        isSystem: c.isSystem,
        archived: c.archived,
    };
}

export function attachmentUrl(id: string): string {
    return `/api/dashboard/notice-board/attachments/${id}`;
}

function toAttachmentDTO(a: EventRow["attachments"][number]): AttachmentDTO {
    return { id: a.id, fileName: a.fileName, mimeType: a.mimeType, size: a.size, url: attachmentUrl(a.id) };
}

/** YYYY-MM-DD of a @db.Date column (stored as UTC midnight). */
export function dateOnlyKey(d: Date | null | undefined): string | null {
    return d ? d.toISOString().slice(0, 10) : null;
}

export function toEventDTO(e: EventRow): NoticeEventDTO {
    return {
        id: e.id,
        title: e.title,
        description: e.description,
        category: toCategoryDTO(e.category),
        startAt: e.startAt.toISOString(),
        endAt: e.endAt ? e.endAt.toISOString() : null,
        allDay: e.allDay,
        location: e.location,
        onlineLink: e.onlineLink,
        priority: e.priority as NoticePriority,
        pinned: e.pinned,
        status: e.status as NoticeStatus,
        cancelReason: e.cancelReason,
        emailEnabled: e.emailEnabled,
        sequence: e.sequence,
        seriesId: e.seriesId,
        batches: e.batches.map((b) => ({ id: b.batch.id, name: b.batch.name })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
        assignees: e.assignees.map((a) => ({ id: a.user.id, displayName: a.user.displayName })),
        attachments: e.attachments.map(toAttachmentDTO),
        recipientCount: e._count.recipients,
        hasMinutes: Boolean(e.minutes),
        openActionItems: e._count.actionItems,
        createdByName: e.createdByName,
        updatedByName: e.updatedByName,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
    };
}

export function toActionItemDTO(
    item: MeetingActionItem & { assignee?: { id: string; displayName: string } | null; event?: { title: string } | null },
): ActionItemDTO {
    return {
        id: item.id,
        eventId: item.eventId,
        ...(item.event ? { eventTitle: item.event.title } : {}),
        task: item.task,
        assignee: item.assignee ? { id: item.assignee.id, displayName: item.assignee.displayName } : null,
        dueDate: dateOnlyKey(item.dueDate),
        done: item.done,
        doneAt: item.doneAt ? item.doneAt.toISOString() : null,
    };
}

export function toEventDetailDTO(e: EventDetailRow, canManage: boolean): NoticeEventDetailDTO {
    const base = toEventDTO({ ...e, minutes: e.minutes ? { id: e.minutes.id } : null });
    const series: SeriesDTO | null = e.series
        ? {
              id: e.series.id,
              frequency: e.series.frequency as SeriesDTO["frequency"],
              interval: e.series.interval,
              weekdays: e.series.weekdays,
              monthDay: e.series.monthDay,
              untilDate: dateOnlyKey(e.series.untilDate)!,
          }
        : null;
    const history: HistoryEntryDTO[] = e.history.map((h) => ({
        id: h.id,
        action: h.action,
        changes: (h.changes && typeof h.changes === "object" && !Array.isArray(h.changes) ? h.changes : {}) as Record<string, unknown>,
        actorName: h.actorName,
        createdAt: h.createdAt.toISOString(),
    }));
    return {
        ...base,
        recipients: canManage ? e.recipients.map((r) => ({ id: r.user.id, displayName: r.user.displayName })) : [],
        series,
        minutes: e.minutes
            ? {
                  discussion: e.minutes.discussion,
                  decisions: e.minutes.decisions,
                  recordedByName: e.minutes.recordedByName,
                  emailedAt: e.minutes.emailedAt ? e.minutes.emailedAt.toISOString() : null,
                  updatedAt: e.minutes.updatedAt.toISOString(),
              }
            : null,
        actionItems: e.actionItems.map(toActionItemDTO),
        history,
    };
}

export function toTemplateDTO(t: { id: string; name: string; steps: Prisma.JsonValue }): TimelineTemplateDTO {
    return { id: t.id, name: t.name, steps: Array.isArray(t.steps) ? (t.steps as unknown as TemplateStep[]) : [] };
}
