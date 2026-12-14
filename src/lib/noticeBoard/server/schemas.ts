/** Request body schemas (zod). Messages are English and shown to the user. */
import { NOTICE_KINDS } from "../kinds";
import { z } from "zod";
import { badRequest } from "./errors";

/** Our own messages: parseBody shows these as-is; zod's built-in ones become a generic line. */
const OWN_MESSAGES = new Set<string>();
function msg(message: string): { message: string } {
    OWN_MESSAGES.add(message);
    return { message };
}

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, msg("Invalid date."));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, msg("Invalid time."));
const id = z.string().min(1).max(64);
const ids = z.array(id).max(500);

export const uploadedFileSchema = z.object({
    fileName: z.string().trim().min(1).max(255),
    storedPath: z.string().min(1).max(500),
    mimeType: z.string().max(200).optional().default(""),
    size: z.number().int().nonnegative().optional().default(0),
});

export const recurrenceSchema = z.object({
    frequency: z.enum(["weekly", "monthly"]),
    interval: z.number().int().min(1).max(52).optional().default(1),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    monthDay: z.number().int().min(1).max(31).optional(),
    untilDate: dateKey,
});

const eventFields = {
    title: z.string().trim().min(1, msg("Enter a title.")).max(300, msg("The title is too long.")),
    description: z.string().max(100_000, msg("The description is too long.")).optional(),
    categoryId: z.string().min(1, msg("Choose a category.")).max(64),
    startDate: dateKey,
    startTime: time.nullable().optional().or(z.literal("").transform(() => null)),
    endDate: dateKey.nullable().optional().or(z.literal("").transform(() => null)),
    endTime: time.nullable().optional().or(z.literal("").transform(() => null)),
    location: z.string().trim().max(500).optional(),
    onlineLink: z
        .string()
        .trim()
        .max(1000)
        .refine((v) => v === "" || /^https?:\/\//i.test(v), msg("The link must start with http:// or https://."))
        .optional(),
    priority: z.enum(["normal", "important", "urgent"]).optional(),
    pinned: z.boolean().optional(),
    batchIds: ids.optional(),
    assigneeIds: ids.optional(),
    emailEnabled: z.boolean().optional(),
    recipientIds: ids.optional(),
    attachments: z.array(uploadedFileSchema).max(20).optional(),
};

export const createEventSchema = z.object({
    ...eventFields,
    recurrence: recurrenceSchema.nullable().optional(),
});

export const updateEventSchema = z.object(eventFields).partial().extend({
    removeAttachmentIds: ids.optional(),
    applyToSeries: z.enum(["this", "following"]).optional(),
});

export type CreateEventBody = z.infer<typeof createEventSchema>;
export type UpdateEventBody = z.infer<typeof updateEventSchema>;

export const actionItemSchema = z.object({
    id: id.optional(),
    task: z.string().trim().min(1, msg("Describe the task.")).max(1000),
    assigneeId: id.nullable().optional(),
    dueDate: dateKey.nullable().optional().or(z.literal("").transform(() => null)),
});

export const minutesSchema = z.object({
    discussion: z.string().max(100_000).optional().default(""),
    decisions: z.string().max(100_000).optional().default(""),
    actionItems: z.array(actionItemSchema).max(100).optional().default([]),
    sendEmail: z.boolean().optional(),
});
export type MinutesBody = z.infer<typeof minutesSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().max(1000).optional().default("") });
export const pinSchema = z.object({ pinned: z.boolean() });
export const doneSchema = z.object({ done: z.boolean() });

export const conflictSchema = z.object({
    excludeEventId: id.optional().nullable(),
    startDate: dateKey,
    startTime: time.nullable().optional().or(z.literal("").transform(() => null)),
    endDate: dateKey.nullable().optional().or(z.literal("").transform(() => null)),
    endTime: time.nullable().optional().or(z.literal("").transform(() => null)),
    userIds: ids.optional().default([]),
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, msg("Invalid color (e.g. #16a34a)."));
export const categorySchema = z.object({
    name: z.string().trim().min(1, msg("Enter a category name.")).max(60, msg("The name is too long.")),
    color: hexColor,
    icon: z.string().trim().min(1).max(16),
    /** Form type (src/lib/noticeBoard/kinds.ts). isMeeting is derived from it. */
    kind: z.enum(NOTICE_KINDS).optional(),
});
export const categoryPatchSchema = categorySchema.partial().extend({ archived: z.boolean().optional() });
export const reorderSchema = z.object({ ids: z.array(id).min(1).max(200) });

export const templateStepSchema = z.object({
    title: z.string().trim().min(1, msg("Enter a step title.")).max(300),
    categoryId: z.string().min(1, msg("Choose a category.")).max(64),
    durationDays: z.number().int().min(1, msg("A step lasts at least 1 day.")).max(366),
    startTime: time.nullable().optional().or(z.literal("").transform(() => null)),
    endTime: time.nullable().optional().or(z.literal("").transform(() => null)),
});
export const templateSchema = z.object({
    name: z.string().trim().min(1, msg("Enter a template name.")).max(120),
    steps: z.array(templateStepSchema).min(1, msg("Add at least one step.")).max(30),
});
export const templatePatchSchema = templateSchema.partial();

export const applyTemplateSchema = z.object({
    batchIds: z.array(id).min(1, msg("Choose at least one batch.")).max(50),
    steps: z.array(
        z
            .object({
                startDate: dateKey,
                endDate: dateKey.nullable().optional().or(z.literal("").transform(() => null)),
                startTime: time.nullable().optional().or(z.literal("").transform(() => null)),
                endTime: time.nullable().optional().or(z.literal("").transform(() => null)),
                title: z.string().trim().max(300).optional(),
            })
            .nullable(),
    ),
    emailEnabled: z.boolean().optional(),
    recipientIds: ids.optional(),
});

/** Parse with a schema; zod failures become a 400 with a readable message. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
    const result = schema.safeParse(body ?? {});
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const custom = issue?.message && OWN_MESSAGES.has(issue.message) ? issue.message : null;
    const where = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
    throw badRequest(custom ?? `Invalid data${where}.`);
}
