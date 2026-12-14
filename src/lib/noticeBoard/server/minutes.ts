import "server-only";
import type { Prisma } from "@prisma/client";
import { sanitizeRichText } from "@/lib/sanitizeHtml";
import { kindConfig } from "../kinds";
import type { ActionItemDTO } from "../types";
import type { PendingNotice } from "./dispatch";
import { conflict, forbidden, notFound } from "./errors";
import { loadEventDTO, recordHistory, type Actor, type UpdateResult } from "./events";
import { MEETINGS_ONLY } from "./kindRules";
import { toActionItemDTO } from "./mappers";
import { loadStaff } from "./refs";
import type { MinutesBody } from "./schemas";

type Tx = Prisma.TransactionClient;

function dueDateValue(key: string | null | undefined): Date | null {
    return key ? new Date(`${key}T00:00:00Z`) : null;
}

/** Upserts minutes + action items (items not in the list are removed; done flags are kept). */
async function writeMinutes(tx: Tx, courseId: string, eventId: string, body: MinutesBody, actor: Actor) {
    await loadStaff(tx, courseId, body.actionItems.map((a) => a.assigneeId ?? "").filter(Boolean));
    const discussion = sanitizeRichText(body.discussion).trim();
    const decisions = sanitizeRichText(body.decisions).trim();
    const existing = await tx.meetingMinutes.findUnique({ where: { eventId } });
    await tx.meetingMinutes.upsert({
        where: { eventId },
        create: { courseId, eventId, discussion, decisions, recordedById: actor.id, recordedByName: actor.name },
        update: { discussion, decisions, recordedById: actor.id, recordedByName: actor.name },
    });

    const items = await tx.meetingActionItem.findMany({ where: { courseId, eventId }, select: { id: true } });
    const existingIds = new Set(items.map((i) => i.id));
    const keep = new Set<string>();
    let order = 0;
    for (const item of body.actionItems) {
        const data = {
            task: item.task.trim(),
            assigneeId: item.assigneeId || null,
            dueDate: dueDateValue(item.dueDate),
            sortOrder: order++,
        };
        if (item.id && existingIds.has(item.id)) {
            keep.add(item.id);
            await tx.meetingActionItem.update({ where: { id: item.id }, data });
        } else {
            await tx.meetingActionItem.create({ data: { ...data, courseId, eventId } });
        }
    }
    const removeIds = [...existingIds].filter((id) => !keep.has(id));
    if (removeIds.length) await tx.meetingActionItem.deleteMany({ where: { courseId, id: { in: removeIds } } });

    return {
        hadMinutes: Boolean(existing),
        actionItems: body.actionItems.length,
        removedItems: removeIds.length,
    };
}

async function loadMeetingEvent(tx: Tx, courseId: string, id: string) {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: { category: true } });
    if (!event) throw notFound();
    if (!kindConfig(event.category.kind).meetingActions) throw conflict(MEETINGS_ONLY);
    return event;
}

function minutesNotice(sendEmail: boolean | undefined, emailEnabled: boolean, eventId: string): PendingNotice[] {
    return sendEmail && emailEnabled ? [{ kind: "minutes", eventId }] : [];
}

export async function completeMeeting(tx: Tx, courseId: string, id: string, body: MinutesBody, actor: Actor): Promise<UpdateResult> {
    const event = await loadMeetingEvent(tx, courseId, id);
    if (event.status === "cancelled") throw conflict("A cancelled meeting can't be completed. Reopen it first.");
    if (event.status === "completed") throw conflict("This meeting is already completed.");
    const summary = await writeMinutes(tx, courseId, id, body, actor);
    await tx.noticeEvent.update({
        where: { id },
        data: { status: "completed", completedAt: new Date(), updatedById: actor.id, updatedByName: actor.name },
    });
    await recordHistory(tx, courseId, id, "completed", { status: { from: event.status, to: "completed" }, actionItems: summary.actionItems }, actor);
    return { event: await loadEventDTO(tx, courseId, id), notices: minutesNotice(body.sendEmail, event.emailEnabled, id) };
}

export async function saveMinutes(tx: Tx, courseId: string, id: string, body: MinutesBody, actor: Actor): Promise<UpdateResult> {
    const event = await loadMeetingEvent(tx, courseId, id);
    const summary = await writeMinutes(tx, courseId, id, body, actor);
    await tx.noticeEvent.update({ where: { id }, data: { updatedById: actor.id, updatedByName: actor.name } });
    await recordHistory(
        tx,
        courseId,
        id,
        "minutes",
        { minutes: summary.hadMinutes ? "updated" : "created", actionItems: summary.actionItems, removedItems: summary.removedItems, emailed: Boolean(body.sendEmail && event.emailEnabled) },
        actor,
    );
    return { event: await loadEventDTO(tx, courseId, id), notices: minutesNotice(body.sendEmail, event.emailEnabled, id) };
}

const itemInclude = {
    assignee: { select: { id: true, displayName: true } },
    event: { select: { title: true } },
} satisfies Prisma.MeetingActionItemInclude;

export async function setActionItemDone(
    tx: Tx,
    courseId: string,
    itemId: string,
    done: boolean,
    actor: Actor,
    canManage: boolean,
): Promise<ActionItemDTO> {
    const item = await tx.meetingActionItem.findFirst({ where: { id: itemId, courseId } });
    if (!item) throw notFound("Task not found.");
    if (!canManage && item.assigneeId !== actor.id) throw forbidden("Only the person assigned or a manager can change this task.");
    const updated = await tx.meetingActionItem.update({
        where: { id: itemId },
        data: done ? { done: true, doneAt: new Date(), doneById: actor.id } : { done: false, doneAt: null, doneById: null },
        include: itemInclude,
    });
    return toActionItemDTO(updated);
}

export async function myOpenTasks(tx: Tx, courseId: string, userId: string): Promise<ActionItemDTO[]> {
    const items = await tx.meetingActionItem.findMany({
        where: { courseId, assigneeId: userId, done: false },
        include: itemInclude,
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        take: 200,
    });
    return items.map(toActionItemDTO);
}
