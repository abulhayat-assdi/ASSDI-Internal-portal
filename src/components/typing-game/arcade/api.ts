/**
 * Arcade API calls from the browser. A reply is only trusted when it is JSON:
 * while the server restarts (a deploy) or a proxy times out, the answer is an
 * HTML or plain-text error page, and parsing that as JSON used to surface
 * "Unexpected token '<'" to the player.
 */

export class ArcadeRequestError extends Error {
  constructor(
    /** Server error code (e.g. BAD_TICKS) or NETWORK / SERVER_UNREACHABLE / UNAUTHORIZED. */
    readonly code: string,
    /** True when asking again a little later can succeed. */
    readonly transient: boolean,
  ) {
    super(code);
    this.name = "ArcadeRequestError";
  }
}

const AUTH_CODES = new Set(["UNAUTHORIZED", "UNAUTHENTICATED", "Unauthorized"]);
const TRANSIENT_CODES = new Set(["SERVER_ERROR", "SERVICE_UNAVAILABLE"]);

export async function postArcade<T>(url: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ArcadeRequestError("NETWORK", true);
  }

  let data: unknown = null;
  try {
    const text = await r.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  const obj = data !== null && typeof data === "object" ? (data as Record<string, unknown>) : null;

  if (!obj) {
    // Not our API answering: a proxy or restart page. Only a login problem is final.
    if (r.status === 401) throw new ArcadeRequestError("UNAUTHORIZED", false);
    throw new ArcadeRequestError("SERVER_UNREACHABLE", true);
  }
  if (!r.ok) {
    const code = typeof obj.error === "string" ? obj.error : `HTTP_${r.status}`;
    if (r.status === 401 || AUTH_CODES.has(code)) throw new ArcadeRequestError("UNAUTHORIZED", false);
    throw new ArcadeRequestError(code, r.status >= 502 || TRANSIENT_CODES.has(code));
  }
  return obj as T;
}

/** Retries transient failures with growing pauses; `onRetry` fires before each new attempt. */
export async function withRetry<T>(run: () => Promise<T>, delaysMs: number[], onRetry?: (attempt: number) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const transient = e instanceof ArcadeRequestError && e.transient;
      if (!transient || attempt >= delaysMs.length) throw e;
      onRetry?.(attempt + 1);
      await new Promise((res) => setTimeout(res, delaysMs[attempt]));
    }
  }
}

/** What the player reads when a call fails, and whether resubmitting the same run makes sense. */
export function describeArcadeError(e: unknown, during: "start" | "finish"): { message: string; canRetry: boolean } {
  const code = e instanceof ArcadeRequestError ? e.code : "UNKNOWN";
  const transient = e instanceof ArcadeRequestError ? e.transient : true;
  switch (code) {
    case "NETWORK":
      return { message: "Couldn't reach the server. Check your internet connection, then try again.", canRetry: true };
    case "SERVER_UNREACHABLE":
    case "SERVER_ERROR":
    case "SERVICE_UNAVAILABLE":
      return {
        message:
          during === "finish"
            ? "The server is busy or restarting. Your run is kept on this page — wait a moment and press Try again."
            : "The server is busy or restarting. Please wait a moment and try again.",
        canRetry: true,
      };
    case "UNAUTHORIZED":
      return { message: "Your login has expired. Please log in again to keep playing.", canRetry: false };
    case "LOCKED":
      return { message: "This game is locked. Unlock it from the games page first.", canRetry: false };
    case "FORBIDDEN":
      return { message: "Your account can't play games right now.", canRetry: false };
    case "FEATURE_OFF":
      return { message: "Games are switched off for now.", canRetry: false };
    case "NOT_FOUND":
      if (during === "start") return { message: "This game isn't available.", canRetry: false };
      return { message: "This run has already ended on the server. Start a new game.", canRetry: false };
    case "ALREADY_FINISHED":
      return { message: "This run has already ended on the server. Start a new game.", canRetry: false };
    case "BAD_TICKS":
    case "BAD_LOG":
    case "TOO_FAST":
    case "TOO_LONG":
    case "BAD_INPUT":
      return { message: "This run couldn't be verified, so its score wasn't saved. Start a new game.", canRetry: false };
    default:
      return { message: `Something went wrong (${code}). Please try again.`, canRetry: transient };
  }
}
