/**
 * Notice board error type (pure — safe to import from unit tests).
 * Route handlers turn it into `{ error }` with its status; messages are Bangla
 * and shown to the user as-is.
 */
export class NoticeBoardError extends Error {
    constructor(
        public status: 400 | 401 | 403 | 404 | 409 | 413 | 500 | 502 | 503,
        message: string,
    ) {
        super(message);
        this.name = "NoticeBoardError";
    }
}

export const badRequest = (message: string) => new NoticeBoardError(400, message);
export const notFound = (message = "প্রোগ্রামটি পাওয়া যায়নি।") => new NoticeBoardError(404, message);
export const conflict = (message: string) => new NoticeBoardError(409, message);
export const forbidden = (message = "এই কাজের অনুমতি আপনার নেই।") => new NoticeBoardError(403, message);
