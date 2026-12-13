import "server-only";

/**
 * Notice board emails. Called by the API routes AFTER their transaction
 * commits; each function loads what it needs itself, decides whether to send
 * (event.emailEnabled, course email_notifications feature, mail configured,
 * at least one recipient with an email) and never throws — failures are logged
 * and recorded in EmailLog. Run them through dispatchInBackground so the HTTP
 * response is not held up.
 *
 * Recipients are always the event's NoticeEventRecipient rows (never students).
 * Each mail carries an .ics (METHOD:REQUEST, or CANCEL for cancellations, with
 * UID = <eventId>@<host> and SEQUENCE = event.sequence) so calendar apps update.
 *
 * STUB: signatures are the contract; the implementation is filled in by the
 * email workstream.
 */

export interface NotifyContext {
    courseId: string;
    eventId: string;
    actorName: string;
}

/** New program created (or occurrences of a new series: called once with the first occurrence + count). */
export async function notifyEventCreated(_ctx: NotifyContext & { occurrenceCount?: number }): Promise<void> {}

/** Date/time changed via Adjust. `previous` is the old range for the "আগের সময় → নতুন সময়" line. */
export async function notifyEventRescheduled(
    _ctx: NotifyContext & { previous: { startAt: Date; endAt: Date | null; allDay: boolean } },
): Promise<void> {}

/** Meeting cancelled (reason is on the event). */
export async function notifyEventCancelled(_ctx: NotifyContext): Promise<void> {}

/** Meeting minutes + action items (on Complete with sendEmail, or minutes re-sent). */
export async function notifyMeetingMinutes(_ctx: NotifyContext): Promise<void> {}
