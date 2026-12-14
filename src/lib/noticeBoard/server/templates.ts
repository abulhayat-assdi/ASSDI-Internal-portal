import "server-only";
import type { Prisma } from "@prisma/client";
import { kindConfig } from "../kinds";
import { addDaysToKey } from "../time";
import type { NoticeEventDTO, TemplateStep } from "../types";
import type { PendingNotice } from "./dispatch";
import { badRequest, notFound } from "./errors";
import { insertEvents, type Actor, type EventSpec } from "./events";
import { normalizeTimeForKind } from "./kindRules";
import { eventInclude, toEventDTO, toTemplateDTO } from "./mappers";
import { allStaffIds, loadBatches, loadCategory, loadStaff } from "./refs";
import type { z } from "zod";
import type { applyTemplateSchema } from "./schemas";
import { fillBatchTitle, resolveTimeRange } from "./timeInput";

type Tx = Prisma.TransactionClient;
type ApplyBody = z.infer<typeof applyTemplateSchema>;

/** Every step's category must belong to the course (archived allowed in a saved template, refused on apply). */
export async function validateSteps(tx: Tx, courseId: string, steps: TemplateStep[]): Promise<TemplateStep[]> {
    const ids = [...new Set(steps.map((s) => s.categoryId))];
    const found = await tx.noticeCategory.findMany({ where: { courseId, id: { in: ids } }, select: { id: true, kind: true } });
    if (found.length !== ids.length) throw badRequest("A step's category was not found.");
    const kindOf = new Map(found.map((c) => [c.id, kindConfig(c.kind)]));
    // Date-range kinds (holiday) are all-day: their steps carry no times.
    steps = steps.map((s) => (kindOf.get(s.categoryId)?.timing === "dateRange" ? { ...s, startTime: null, endTime: null } : s));
    // A multi-day program with a start time needs an end time (resolveTimeRange
    // refuses it) — catch it here, or the template could never be applied.
    const bad = steps.find((s) => s.durationDays > 1 && s.startTime && !s.endTime);
    if (bad) throw badRequest(`"${bad.title.trim()}" runs over several days: set an end time with the start time, or leave both empty.`);
    return steps.map((s) => ({
        title: s.title.trim(),
        categoryId: s.categoryId,
        durationDays: s.durationDays,
        startTime: s.startTime || null,
        endTime: s.startTime ? s.endTime || null : null,
    }));
}

export async function applyTemplate(
    tx: Tx,
    courseId: string,
    templateId: string,
    body: ApplyBody,
    actor: Actor,
): Promise<{ events: NoticeEventDTO[]; notices: PendingNotice[] }> {
    const template = await tx.batchTimelineTemplate.findFirst({ where: { id: templateId, courseId } });
    if (!template) throw notFound("Template not found.");
    const steps = toTemplateDTO(template).steps;
    if (body.steps.length !== steps.length) throw badRequest("The steps sent don't match the template.");
    if (body.steps.every((s) => s === null)) throw badRequest("Set a date for at least one step.");

    const batches = await loadBatches(tx, courseId, body.batchIds);
    const emailEnabled = Boolean(body.emailEnabled);
    let recipientIds: string[] = [];
    if (emailEnabled) {
        if (body.recipientIds === undefined) recipientIds = await allStaffIds(tx, courseId);
        else {
            await loadStaff(tx, courseId, body.recipientIds);
            recipientIds = [...new Set(body.recipientIds)];
        }
    }

    const specs: EventSpec[] = [];
    for (let i = 0; i < steps.length; i++) {
        const input = body.steps[i];
        if (!input) continue;
        const step = steps[i];
        const cfg = kindConfig((await loadCategory(tx, courseId, step.categoryId)).kind);
        let startTime = input.startTime !== undefined ? input.startTime : step.startTime ?? null;
        let endTime = input.endTime !== undefined ? input.endTime : step.endTime ?? null;
        let endDate = input.endDate || (step.durationDays > 1 ? addDaysToKey(input.startDate, step.durationDays - 1) : null);
        // An application step closes after its duration; a one-day step closes the day it opens.
        if (cfg.timing === "window" && !endDate) endDate = input.startDate;
        // Templates saved before that check: a multi-day step whose times came
        // from the template with no end time is applied as all-day, not refused.
        if (endDate && endDate > input.startDate && startTime && !endTime && input.startTime === undefined) {
            startTime = null;
            endTime = null;
        }
        // Kind rules (step programs already have no location, link, assignees or priority).
        const range = resolveTimeRange(normalizeTimeForKind(cfg, { startDate: input.startDate, startTime, endDate, endTime }));
        const titleTemplate = input.title?.trim() || step.title;
        for (const [batchId, batchName] of batches) {
            specs.push({
                categoryId: step.categoryId,
                title: fillBatchTitle(titleTemplate, batchName).slice(0, 300),
                description: "",
                range,
                location: "",
                onlineLink: "",
                priority: "normal",
                pinned: false,
                emailEnabled,
                seriesId: null,
                batchIds: [batchId],
                assigneeIds: [],
                recipientIds,
                attachments: [],
                historyChanges: { template: { id: template.id, name: template.name } },
            });
        }
    }
    if (specs.length > 300) throw badRequest("You can create at most 300 programs at once.");

    const ids = await insertEvents(tx, courseId, specs, actor);
    const rows = await tx.noticeEvent.findMany({ where: { courseId, id: { in: ids } }, include: eventInclude, orderBy: { startAt: "asc" } });
    return {
        events: rows.map(toEventDTO),
        // One summary mail for the whole timeline, not one mail per program.
        notices: emailEnabled && ids.length ? [{ kind: "timeline" as const, eventIds: ids, templateName: template.name }] : [],
    };
}
