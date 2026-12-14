import "server-only";
import type { Prisma } from "@prisma/client";
import { addDaysToKey } from "../time";
import type { NoticeEventDTO, TemplateStep } from "../types";
import type { PendingNotice } from "./dispatch";
import { badRequest, notFound } from "./errors";
import { insertEvents, type Actor, type EventSpec } from "./events";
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
    const found = await tx.noticeCategory.findMany({ where: { courseId, id: { in: ids } }, select: { id: true } });
    if (found.length !== ids.length) throw badRequest("একটি ধাপের ক্যাটাগরি পাওয়া যায়নি।");
    // A multi-day program with a start time needs an end time (resolveTimeRange
    // refuses it) — catch it here, or the template could never be applied.
    const bad = steps.find((s) => s.durationDays > 1 && s.startTime && !s.endTime);
    if (bad) throw badRequest(`"${bad.title.trim()}" একাধিক দিনের ধাপ — শুরুর সময় দিলে শেষের সময়ও দিন, নয়তো সময় ফাঁকা রাখুন।`);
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
    if (!template) throw notFound("টেমপ্লেটটি পাওয়া যায়নি।");
    const steps = toTemplateDTO(template).steps;
    if (body.steps.length !== steps.length) throw badRequest("টেমপ্লেটের ধাপের সংখ্যার সাথে তথ্য মিলছে না।");
    if (body.steps.every((s) => s === null)) throw badRequest("কমপক্ষে একটি ধাপের তারিখ দিন।");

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
        await loadCategory(tx, courseId, step.categoryId);
        let startTime = input.startTime !== undefined ? input.startTime : step.startTime ?? null;
        let endTime = input.endTime !== undefined ? input.endTime : step.endTime ?? null;
        const endDate = input.endDate || (step.durationDays > 1 ? addDaysToKey(input.startDate, step.durationDays - 1) : null);
        // Templates saved before that check: a multi-day step whose times came
        // from the template with no end time is applied as all-day, not refused.
        if (endDate && endDate > input.startDate && startTime && !endTime && input.startTime === undefined) {
            startTime = null;
            endTime = null;
        }
        const range = resolveTimeRange({ startDate: input.startDate, startTime, endDate, endTime });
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
    if (specs.length > 300) throw badRequest("একবারে সর্বোচ্চ ৩০০টি প্রোগ্রাম তৈরি করা যায়।");

    const ids = await insertEvents(tx, courseId, specs, actor);
    const rows = await tx.noticeEvent.findMany({ where: { courseId, id: { in: ids } }, include: eventInclude, orderBy: { startAt: "asc" } });
    return {
        events: rows.map(toEventDTO),
        // One summary mail for the whole timeline, not one mail per program.
        notices: emailEnabled && ids.length ? [{ kind: "timeline" as const, eventIds: ids, templateName: template.name }] : [],
    };
}
