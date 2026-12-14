import "server-only";
import { randomUUID } from "crypto";
import type { NoticeCategory, Prisma } from "@prisma/client";
import { sanitizeRichText } from "@/lib/sanitizeHtml";
import { htmlToPlainText } from "../ics";
import { kindConfig } from "../kinds";
import { addDaysToKey, dhakaDateKey, effectiveEnd, type TimeRange } from "../time";
import type { NoticeEventDTO, UploadedFileDTO } from "../types";
import type { PendingNotice } from "./dispatch";
import { conflict, notFound } from "./errors";
import { assertRepeatAllowed, MEETINGS_ONLY, normalizeForKind, normalizeTimeForKind } from "./kindRules";
import { eventInclude, toEventDTO } from "./mappers";
import { expandRecurrence, keyDayDiff, normalizeRecurrence } from "./recurrence";
import { activeStaff, allStaffIds, loadBatches, loadCategory } from "./refs";
import type { CreateEventBody, UpdateEventBody } from "./schemas";
import { removeOrphanFiles } from "./storage";
import { diffFields, resolveTimeRange, sameRange, timeFieldsOf, type TimeFields } from "./timeInput";

export interface Actor {
    id: string;
    name: string;
}

type Tx = Prisma.TransactionClient;

export interface EventSpec {
    id?: string;
    categoryId: string;
    title: string;
    description: string;
    range: TimeRange;
    location: string;
    onlineLink: string;
    priority: string;
    pinned: boolean;
    emailEnabled: boolean;
    seriesId: string | null;
    batchIds: string[];
    assigneeIds: string[];
    recipientIds: string[];
    attachments: UploadedFileDTO[];
    historyAction?: string;
    historyChanges?: Record<string, unknown>;
}

export function cleanDescription(html: string | undefined | null): string {
    const clean = sanitizeRichText(html ?? "").trim();
    return (htmlToPlainText(clean) || /<img/i.test(clean)) ? clean : "";
}

function previewText(html: string): string {
    const text = htmlToPlainText(html).replace(/\s+/g, " ").trim();
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

export async function recordHistory(
    tx: Tx,
    courseId: string,
    eventId: string,
    action: string,
    changes: Record<string, unknown>,
    actor: Actor,
): Promise<void> {
    await tx.noticeEventHistory.create({
        data: { courseId, eventId, action, changes: changes as Prisma.InputJsonValue, actorId: actor.id, actorName: actor.name },
    });
}

/** Bulk-inserts events with their links + a history row each (a handful of queries, any count). */
export async function insertEvents(tx: Tx, courseId: string, specs: EventSpec[], actor: Actor): Promise<string[]> {
    const rows = specs.map((s) => ({ ...s, id: s.id ?? randomUUID() }));
    if (!rows.length) return [];
    await tx.noticeEvent.createMany({
        data: rows.map((s) => ({
            id: s.id,
            courseId,
            categoryId: s.categoryId,
            title: s.title,
            description: s.description,
            startAt: s.range.startAt,
            endAt: s.range.endAt,
            allDay: s.range.allDay,
            location: s.location,
            onlineLink: s.onlineLink,
            priority: s.priority,
            pinned: s.pinned,
            emailEnabled: s.emailEnabled,
            seriesId: s.seriesId,
            createdById: actor.id,
            createdByName: actor.name,
            updatedById: actor.id,
            updatedByName: actor.name,
        })),
    });
    const batches = rows.flatMap((s) => [...new Set(s.batchIds)].map((batchId) => ({ courseId, eventId: s.id, batchId })));
    const assignees = rows.flatMap((s) => [...new Set(s.assigneeIds)].map((userId) => ({ courseId, eventId: s.id, userId })));
    const recipients = rows.flatMap((s) =>
        s.emailEnabled ? [...new Set(s.recipientIds)].map((userId) => ({ courseId, eventId: s.id, userId })) : [],
    );
    const attachments = rows.flatMap((s) =>
        s.attachments.map((a) => ({
            courseId,
            eventId: s.id,
            fileName: a.fileName,
            storedPath: a.storedPath,
            mimeType: a.mimeType,
            size: a.size,
            uploadedById: actor.id,
        })),
    );
    if (batches.length) await tx.noticeEventBatch.createMany({ data: batches });
    if (assignees.length) await tx.noticeEventAssignee.createMany({ data: assignees });
    if (recipients.length) await tx.noticeEventRecipient.createMany({ data: recipients });
    if (attachments.length) await tx.noticeEventAttachment.createMany({ data: attachments });
    await tx.noticeEventHistory.createMany({
        data: rows.map((s) => ({
            courseId,
            eventId: s.id,
            action: s.historyAction ?? "created",
            changes: (s.historyChanges ?? {}) as Prisma.InputJsonValue,
            actorId: actor.id,
            actorName: actor.name,
        })),
    });
    return rows.map((r) => r.id);
}

export async function loadEventDTO(tx: Tx, courseId: string, id: string): Promise<NoticeEventDTO> {
    const row = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: eventInclude });
    if (!row) throw notFound();
    return toEventDTO(row);
}

/** Recipients when email is on: the given ids, else every active staff member. */
async function resolveRecipients(tx: Tx, courseId: string, emailEnabled: boolean, recipientIds: string[] | undefined): Promise<string[]> {
    if (!emailEnabled) return [];
    if (recipientIds === undefined) return allStaffIds(tx, courseId);
    return [...(await activeStaff(tx, courseId, recipientIds)).keys()];
}

// ── Create ──────────────────────────────────────────────────────────────

export interface CreateResult {
    event: NoticeEventDTO;
    created: number;
    notices: PendingNotice[];
}

export async function createEvent(tx: Tx, courseId: string, body: CreateEventBody, files: UploadedFileDTO[], actor: Actor): Promise<CreateResult> {
    const category = await loadCategory(tx, courseId, body.categoryId);
    const cfg = kindConfig(category.kind);
    assertRepeatAllowed(cfg, body.recurrence);
    const kindFields = normalizeForKind(cfg, {
        location: body.location?.trim() ?? "",
        onlineLink: body.onlineLink?.trim() ?? "",
        priority: body.priority ?? "normal",
        assigneeIds: body.assigneeIds ?? [],
    });
    const timeFields = normalizeTimeForKind(cfg, {
        startDate: body.startDate,
        startTime: body.startTime ?? null,
        endDate: body.endDate ?? null,
        endTime: body.endTime ?? null,
    });
    const range = resolveTimeRange(timeFields);
    await loadBatches(tx, courseId, body.batchIds ?? []);
    // Drop anyone no longer active staff (e.g. a duplicate of an older event).
    body = { ...body, assigneeIds: [...(await activeStaff(tx, courseId, kindFields.assigneeIds)).keys()] };
    const emailEnabled = Boolean(body.emailEnabled);
    const recipientIds = await resolveRecipients(tx, courseId, emailEnabled, body.recipientIds);

    const base: Omit<EventSpec, "range" | "seriesId"> = {
        categoryId: body.categoryId,
        title: body.title.trim(),
        description: cleanDescription(body.description),
        location: kindFields.location,
        onlineLink: kindFields.onlineLink,
        priority: kindFields.priority,
        pinned: Boolean(body.pinned),
        emailEnabled,
        batchIds: body.batchIds ?? [],
        assigneeIds: body.assigneeIds ?? [],
        recipientIds,
        attachments: files,
    };

    let specs: EventSpec[];
    if (body.recurrence) {
        const dates = expandRecurrence(body.startDate, body.recurrence);
        const rule = normalizeRecurrence(body.startDate, body.recurrence);
        const series = await tx.noticeSeries.create({
            data: {
                courseId,
                frequency: rule.frequency,
                interval: rule.interval,
                weekdays: rule.weekdays,
                monthDay: rule.monthDay,
                untilDate: new Date(`${rule.untilDate}T00:00:00Z`),
            },
        });
        const fields = timeFieldsOf(range);
        const span = fields.endDate ? keyDayDiff(fields.startDate, fields.endDate) : null;
        specs = dates.map((date) => ({
            ...base,
            seriesId: series.id,
            range: resolveTimeRange({
                startDate: date,
                startTime: fields.startTime,
                endDate: span !== null ? addDaysToKey(date, span) : null,
                endTime: fields.endTime,
            }),
        }));
    } else {
        specs = [{ ...base, seriesId: null, range }];
    }

    const ids = await insertEvents(tx, courseId, specs, actor);
    const event = await loadEventDTO(tx, courseId, ids[0]);
    return {
        event,
        created: ids.length,
        notices: emailEnabled ? [{ kind: "created", eventId: ids[0], occurrenceCount: ids.length > 1 ? ids.length : undefined }] : [],
    };
}

// ── Update ("Adjust") ───────────────────────────────────────────────────

const fullInclude = {
    category: true,
    batches: { include: { batch: { select: { id: true, name: true } } } },
    assignees: { include: { user: { select: { id: true, displayName: true } } } },
    recipients: { select: { userId: true } },
    attachments: true,
} satisfies Prisma.NoticeEventInclude;
type FullEvent = Prisma.NoticeEventGetPayload<{ include: typeof fullInclude }>;

function sameSet(a: string[], b: string[]): boolean {
    const x = new Set(a);
    const y = new Set(b);
    return x.size === y.size && [...x].every((v) => y.has(v));
}

function rangeView(r: TimeRange) {
    return { startAt: r.startAt.toISOString(), endAt: r.endAt ? r.endAt.toISOString() : null, allDay: r.allDay };
}

export interface UpdateResult {
    event: NoticeEventDTO;
    notices: PendingNotice[];
    /** Stored files no attachment row uses any more — unlink after commit. */
    orphanFiles?: string[];
}

export async function updateEvent(
    tx: Tx,
    courseId: string,
    id: string,
    body: UpdateEventBody,
    newFiles: UploadedFileDTO[],
    actor: Actor,
): Promise<UpdateResult> {
    const primary = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: fullInclude });
    if (!primary) throw notFound();

    let targets: FullEvent[] = [primary];
    if (body.applyToSeries === "following" && primary.seriesId) {
        targets = await tx.noticeEvent.findMany({
            where: { courseId, seriesId: primary.seriesId, startAt: { gte: primary.startAt } },
            include: fullInclude,
            orderBy: { startAt: "asc" },
        });
        if (!targets.some((t) => t.id === primary.id)) targets.unshift(primary);
    }

    // Validate references once.
    let newCategory: NoticeCategory | null = null;
    if (body.categoryId !== undefined && body.categoryId !== primary.categoryId) {
        newCategory = await loadCategory(tx, courseId, body.categoryId);
    }
    const batchNames = body.batchIds !== undefined ? await loadBatches(tx, courseId, body.batchIds) : null;
    // The edit form sends links back as loaded; anyone deleted / no longer staff since is dropped, not an error.
    const assigneeNames = body.assigneeIds !== undefined ? await activeStaff(tx, courseId, body.assigneeIds) : null;
    // Form-type rules follow the (new) category; a switch applies the new kind's rules.
    const primaryCfg = kindConfig((newCategory ?? primary.category).kind);
    if (body.recipientIds !== undefined) body = { ...body, recipientIds: [...(await activeStaff(tx, courseId, body.recipientIds)).keys()] };

    // Time: merged form fields of the primary; following occurrences shift by the same day delta.
    const timeKeys = (["startDate", "startTime", "endDate", "endTime"] as const).filter((k) => body[k] !== undefined);
    const oldPrimaryFields = timeFieldsOf(primary);
    let primaryFields: TimeFields | null = null;
    if (timeKeys.length || newCategory) {
        primaryFields = { ...oldPrimaryFields };
        for (const k of timeKeys) (primaryFields as unknown as Record<string, unknown>)[k] = body[k] ?? null;
        if (!primaryFields.startDate) primaryFields.startDate = oldPrimaryFields.startDate;
        // Start date moved but no end date sent: keep the program's length (a
        // single-day meeting moved to tomorrow ends tomorrow, not "before start").
        if (body.endDate === undefined && oldPrimaryFields.endDate && primaryFields.startDate !== oldPrimaryFields.startDate) {
            primaryFields.endDate = addDaysToKey(
                primaryFields.startDate,
                keyDayDiff(oldPrimaryFields.startDate, oldPrimaryFields.endDate),
            );
        }
        primaryFields = normalizeTimeForKind(primaryCfg, primaryFields);
        const nextRange = resolveTimeRange(primaryFields); // validate early
        // The form always sends the time fields; unchanged ones must not re-time
        // the following occurrences of a series (they may have been moved one by one).
        if (sameRange(nextRange, { startAt: primary.startAt, endAt: primary.endAt, allDay: primary.allDay })) primaryFields = null;
    }
    const dayShift = primaryFields ? keyDayDiff(oldPrimaryFields.startDate, primaryFields.startDate) : 0;
    const span = primaryFields?.endDate ? keyDayDiff(primaryFields.startDate, primaryFields.endDate) : null;

    // Attachments to remove are picked on the primary; the same files go on every target.
    let removePaths: string[] = [];
    if (body.removeAttachmentIds?.length) {
        removePaths = primary.attachments.filter((a) => body.removeAttachmentIds!.includes(a.id)).map((a) => a.storedPath);
    }

    const notices: PendingNotice[] = [];
    const allStaff = body.emailEnabled === true ? await allStaffIds(tx, courseId) : [];

    for (const t of targets) {
        const before: TimeRange = { startAt: t.startAt, endAt: t.endAt, allDay: t.allDay };
        let after: TimeRange = before;
        if (primaryFields) {
            if (t.id === primary.id) {
                after = resolveTimeRange(primaryFields);
            } else {
                const start = addDaysToKey(dhakaDateKey(t.startAt), dayShift);
                after = resolveTimeRange({
                    startDate: start,
                    startTime: primaryFields.startTime ?? null,
                    endDate: span !== null ? addDaysToKey(start, span) : null,
                    endTime: primaryFields.endTime ?? null,
                });
            }
        }
        const timeChanged = !sameRange(before, after);

        const scalarBefore: Record<string, unknown> = {
            title: t.title,
            description: previewText(t.description),
            category: t.category.name,
            location: t.location,
            onlineLink: t.onlineLink,
            priority: t.priority,
            pinned: t.pinned,
            emailEnabled: t.emailEnabled,
        };
        const data: Prisma.NoticeEventUncheckedUpdateInput = {};
        if (body.title !== undefined) data.title = body.title.trim();
        if (body.description !== undefined) data.description = cleanDescription(body.description);
        if (newCategory) data.categoryId = newCategory.id;
        if (body.location !== undefined) data.location = body.location.trim();
        if (body.onlineLink !== undefined) data.onlineLink = body.onlineLink.trim();
        if (body.priority !== undefined) data.priority = body.priority;
        if (body.pinned !== undefined) data.pinned = body.pinned;
        if (body.emailEnabled !== undefined) data.emailEnabled = body.emailEnabled;
        // Fields the target's kind does not have are cleared (shows in history like any edit).
        const cfg = kindConfig((newCategory ?? t.category).kind);
        const kindFields = normalizeForKind(cfg, {
            location: (data.location as string | undefined) ?? t.location,
            onlineLink: (data.onlineLink as string | undefined) ?? t.onlineLink,
            priority: (data.priority as string | undefined) ?? t.priority,
            assigneeIds: [],
        });
        if (kindFields.location !== t.location || data.location !== undefined) data.location = kindFields.location;
        if (kindFields.onlineLink !== t.onlineLink || data.onlineLink !== undefined) data.onlineLink = kindFields.onlineLink;
        if (kindFields.priority !== t.priority || data.priority !== undefined) data.priority = kindFields.priority;
        const targetAssignees = cfg.responsible ? assigneeNames : new Map<string, string>();
        const emailAfter = body.emailEnabled ?? t.emailEnabled;
        const scalarAfter: Record<string, unknown> = {
            title: data.title ?? t.title,
            description: data.description !== undefined ? previewText(data.description as string) : scalarBefore.description,
            category: newCategory ? newCategory.name : t.category.name,
            location: data.location ?? t.location,
            onlineLink: data.onlineLink ?? t.onlineLink,
            priority: data.priority ?? t.priority,
            pinned: data.pinned ?? t.pinned,
            emailEnabled: emailAfter,
        };
        const changes: Record<string, unknown> = diffFields(scalarBefore, scalarAfter);
        if (timeChanged) {
            Object.assign(changes, diffFields(rangeView(before), rangeView(after)));
            data.startAt = after.startAt;
            data.endAt = after.endAt;
            data.allDay = after.allDay;
            data.sequence = { increment: 1 };
            data.reminderSentAt = null;
        }

        // Links
        if (batchNames && !sameSet(t.batches.map((b) => b.batchId), [...batchNames.keys()])) {
            changes.batches = { from: t.batches.map((b) => b.batch.name), to: [...batchNames.values()] };
            await tx.noticeEventBatch.deleteMany({ where: { courseId, eventId: t.id } });
            if (batchNames.size) {
                await tx.noticeEventBatch.createMany({ data: [...batchNames.keys()].map((batchId) => ({ courseId, eventId: t.id, batchId })) });
            }
        }
        if (targetAssignees && !sameSet(t.assignees.map((a) => a.userId), [...targetAssignees.keys()])) {
            changes.assignees = { from: t.assignees.map((a) => a.user.displayName), to: [...targetAssignees.values()] };
            await tx.noticeEventAssignee.deleteMany({ where: { courseId, eventId: t.id } });
            if (targetAssignees.size) {
                await tx.noticeEventAssignee.createMany({ data: [...targetAssignees.keys()].map((userId) => ({ courseId, eventId: t.id, userId })) });
            }
        }
        const currentRecipients = t.recipients.map((r) => r.userId);
        let nextRecipients = currentRecipients;
        if (!emailAfter) nextRecipients = [];
        else if (body.recipientIds !== undefined) nextRecipients = [...new Set(body.recipientIds)];
        else if (!t.emailEnabled && currentRecipients.length === 0) nextRecipients = allStaff;
        if (!sameSet(currentRecipients, nextRecipients)) {
            changes.recipients = { from: currentRecipients.length, to: nextRecipients.length };
            await tx.noticeEventRecipient.deleteMany({ where: { courseId, eventId: t.id } });
            if (nextRecipients.length) {
                await tx.noticeEventRecipient.createMany({ data: nextRecipients.map((userId) => ({ courseId, eventId: t.id, userId })) });
            }
        }

        // Attachments
        const removed = t.attachments.filter((a) => removePaths.includes(a.storedPath));
        if (removed.length) {
            await tx.noticeEventAttachment.deleteMany({ where: { courseId, id: { in: removed.map((a) => a.id) } } });
            changes.attachmentsRemoved = removed.map((a) => a.fileName);
        }
        if (newFiles.length) {
            await tx.noticeEventAttachment.createMany({
                data: newFiles.map((f) => ({ courseId, eventId: t.id, fileName: f.fileName, storedPath: f.storedPath, mimeType: f.mimeType, size: f.size, uploadedById: actor.id })),
            });
            changes.attachmentsAdded = newFiles.map((f) => f.fileName);
        }

        if (Object.keys(changes).length === 0) continue;
        data.updatedById = actor.id;
        data.updatedByName = actor.name;
        await tx.noticeEvent.update({ where: { id: t.id }, data });
        await recordHistory(tx, courseId, t.id, timeChanged ? "rescheduled" : "updated", changes, actor);

        if (emailAfter && t.status === "scheduled") {
            if (!t.emailEnabled) {
                // Switched on (again): everyone gets the invite; a re-enable is a new mail, not a duplicate.
                notices.push({ kind: "created", eventId: t.id, resend: true });
            } else {
                if (timeChanged) notices.push({ kind: "rescheduled", eventId: t.id, previous: before });
                // People added while email was already on get the invite (the others already have it;
                // on a time change the reschedule mail above reaches them too).
                const added = nextRecipients.filter((u) => !currentRecipients.includes(u));
                if (added.length && !timeChanged) notices.push({ kind: "created", eventId: t.id, onlyUserIds: added });
            }
        }
    }

    const orphanFiles = removePaths.length ? await removeOrphanFiles(tx, courseId, removePaths) : [];
    return { event: await loadEventDTO(tx, courseId, primary.id), notices, orphanFiles };
}

// ── Delete ──────────────────────────────────────────────────────────────

/** Ids a delete would remove that still matter to recipients (email on, scheduled, not over yet). */
export async function upcomingMailedTargets(tx: Tx, courseId: string, id: string, series: "this" | "following"): Promise<string[]> {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, select: { id: true, seriesId: true, startAt: true } });
    if (!event) return [];
    const rows = await tx.noticeEvent.findMany({
        where: {
            ...(series === "following" && event.seriesId ? { seriesId: event.seriesId, startAt: { gte: event.startAt } } : { id: event.id }),
            courseId,
            emailEnabled: true,
            status: "scheduled",
        },
        select: { id: true, startAt: true, endAt: true, allDay: true },
    });
    const now = new Date();
    return rows.filter((r) => effectiveEnd(r) > now).map((r) => r.id);
}

/** Deletes one event (or it and the following ones of its series). Returns stored paths to unlink. */
export async function deleteEvent(tx: Tx, courseId: string, id: string, series: "this" | "following"): Promise<string[]> {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, select: { id: true, seriesId: true, startAt: true } });
    if (!event) throw notFound();
    const where: Prisma.NoticeEventWhereInput =
        series === "following" && event.seriesId
            ? { courseId, seriesId: event.seriesId, startAt: { gte: event.startAt } }
            : { courseId, id: event.id };
    const attachments = await tx.noticeEventAttachment.findMany({ where: { courseId, event: where }, select: { storedPath: true } });
    await tx.noticeEvent.deleteMany({ where });
    if (event.seriesId) {
        const left = await tx.noticeEvent.count({ where: { courseId, seriesId: event.seriesId } });
        if (left === 0) await tx.noticeSeries.deleteMany({ where: { courseId, id: event.seriesId } });
    }
    return removeOrphanFiles(tx, courseId, attachments.map((a) => a.storedPath));
}

// ── Pin / duplicate / status ────────────────────────────────────────────

export async function setPinned(tx: Tx, courseId: string, id: string, pinned: boolean, actor: Actor): Promise<NoticeEventDTO> {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, select: { id: true, pinned: true } });
    if (!event) throw notFound();
    if (event.pinned !== pinned) {
        await tx.noticeEvent.update({ where: { id }, data: { pinned, updatedById: actor.id, updatedByName: actor.name } });
        await recordHistory(tx, courseId, id, pinned ? "pinned" : "unpinned", { pinned: { from: !pinned, to: pinned } }, actor);
    }
    return loadEventDTO(tx, courseId, id);
}

export async function duplicateEvent(tx: Tx, courseId: string, id: string, actor: Actor): Promise<CreateResult> {
    const e = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: fullInclude });
    if (!e) throw notFound();
    // An archived category cannot take new programs: fall back to the first active one.
    let category = e.category;
    if (e.category.archived) {
        const active = await tx.noticeCategory.findFirst({ where: { courseId, archived: false }, orderBy: { sortOrder: "asc" } });
        if (!active) throw conflict("There is no active category.");
        category = active;
    }
    const categoryId = category.id;
    const cfg = kindConfig(category.kind);
    const kindFields = normalizeForKind(cfg, {
        location: e.location,
        onlineLink: e.onlineLink,
        priority: e.priority,
        assigneeIds: e.assignees.map((a) => a.userId),
    });
    const sourceRange: TimeRange = { startAt: e.startAt, endAt: e.endAt, allDay: e.allDay };
    const timeFields = timeFieldsOf(sourceRange);
    const normalizedTime = normalizeTimeForKind(cfg, timeFields);
    const range = normalizedTime === timeFields ? sourceRange : resolveTimeRange(normalizedTime);
    const title = `${e.title} (copy)`.slice(0, 300);
    const [newId] = await insertEvents(
        tx,
        courseId,
        [
            {
                categoryId,
                title,
                description: e.description,
                range,
                location: kindFields.location,
                onlineLink: kindFields.onlineLink,
                priority: kindFields.priority,
                pinned: false,
                emailEnabled: e.emailEnabled,
                seriesId: null,
                batchIds: e.batches.map((b) => b.batchId),
                assigneeIds: kindFields.assigneeIds,
                recipientIds: e.recipients.map((r) => r.userId),
                attachments: e.attachments.map((a) => ({ fileName: a.fileName, storedPath: a.storedPath, mimeType: a.mimeType, size: a.size })),
                historyChanges: { duplicatedFrom: { id: e.id, title: e.title } },
            },
        ],
        actor,
    );
    return {
        event: await loadEventDTO(tx, courseId, newId),
        created: 1,
        notices: e.emailEnabled ? [{ kind: "created", eventId: newId }] : [],
    };
}

async function loadMeeting(tx: Tx, courseId: string, id: string) {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: { category: true } });
    if (!event) throw notFound();
    if (!kindConfig(event.category.kind).meetingActions) throw conflict(MEETINGS_ONLY);
    return event;
}

export async function cancelEvent(tx: Tx, courseId: string, id: string, reason: string, actor: Actor): Promise<UpdateResult> {
    const event = await loadMeeting(tx, courseId, id);
    if (event.status !== "scheduled") throw conflict("Only scheduled (upcoming or ongoing) meetings can be cancelled.");
    await tx.noticeEvent.update({
        where: { id },
        data: { status: "cancelled", cancelReason: reason || null, cancelledAt: new Date(), updatedById: actor.id, updatedByName: actor.name },
    });
    await recordHistory(tx, courseId, id, "cancelled", { status: { from: event.status, to: "cancelled" }, reason }, actor);
    return {
        event: await loadEventDTO(tx, courseId, id),
        notices: event.emailEnabled ? [{ kind: "cancelled", eventId: id }] : [],
    };
}

export async function reopenEvent(tx: Tx, courseId: string, id: string, actor: Actor): Promise<NoticeEventDTO> {
    const event = await tx.noticeEvent.findFirst({ where: { id, courseId }, select: { status: true } });
    if (!event) throw notFound();
    if (event.status === "scheduled") throw conflict("This program is already active.");
    await tx.noticeEvent.update({
        where: { id },
        data: { status: "scheduled", cancelReason: null, cancelledAt: null, completedAt: null, updatedById: actor.id, updatedByName: actor.name },
    });
    await recordHistory(tx, courseId, id, "reopened", { status: { from: event.status, to: "scheduled" } }, actor);
    return loadEventDTO(tx, courseId, id);
}
