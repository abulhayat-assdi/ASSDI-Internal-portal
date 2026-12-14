/**
 * Form-type (kind) rules applied on every write: fields a kind does not have
 * are cleared, and the kind's timing rules are enforced. Pure — safe to import
 * from unit tests.
 */
import type { KindConfig } from "../kinds";
import { badRequest } from "./errors";
import type { TimeFields } from "./timeInput";

export const REPEAT_NOT_ALLOWED = "This type can't repeat.";
export const WINDOW_NEEDS_CLOSE = "Set when applications close.";
/** Complete / cancel / minutes on a kind without meetingActions. */
export const MEETINGS_ONLY = "This is only available for meetings.";

/** The per-program fields a kind can switch off. */
export interface KindFields {
    location: string;
    onlineLink: string;
    priority: string;
    assigneeIds: string[];
}

/**
 * Clears what the kind does not have:
 *  - location: false   → location ""
 *  - link: null        → onlineLink ""
 *  - responsible: false → no assignees
 *  - priority: false   → priority "normal"
 */
export function normalizeForKind<T extends KindFields>(cfg: KindConfig, fields: T): T {
    return {
        ...fields,
        location: cfg.location ? fields.location : "",
        onlineLink: cfg.link ? fields.onlineLink : "",
        priority: cfg.priority ? fields.priority : "normal",
        assigneeIds: cfg.responsible ? fields.assigneeIds : [],
    };
}

/**
 * Timing rules on the form's time fields:
 *  - dateRange → all-day (times dropped)
 *  - window    → an end (closing) date is required
 * Other timings are returned unchanged.
 */
export function normalizeTimeForKind<T extends TimeFields>(cfg: KindConfig, fields: T): T {
    if (cfg.timing === "dateRange") return { ...fields, startTime: null, endTime: null };
    if (cfg.timing === "window" && !fields.endDate) throw badRequest(WINDOW_NEEDS_CLOSE);
    return fields;
}

/** A recurrence on a kind that can't repeat is refused. */
export function assertRepeatAllowed(cfg: KindConfig, recurrence: unknown): void {
    if (recurrence && !cfg.repeat) throw badRequest(REPEAT_NOT_ALLOWED);
}
