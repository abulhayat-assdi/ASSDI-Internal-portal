import { afterEach, describe, expect, it, vi } from "vitest";
import { ArcadeRequestError, describeArcadeError, postArcade, withRetry } from "./api";

function reply(body: string, status: number, type = "application/json"): Response {
  return new Response(body, { status, headers: { "Content-Type": type } });
}

afterEach(() => vi.unstubAllGlobals());

describe("postArcade", () => {
  it("returns parsed JSON on success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply('{"sessionId":"x"}', 200)));
    await expect(postArcade("/api/x")).resolves.toEqual({ sessionId: "x" });
  });

  it("turns an HTML error page into a transient SERVER_UNREACHABLE", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply("<!DOCTYPE html><html>502</html>", 502, "text/html")));
    const e = await postArcade("/api/x").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ArcadeRequestError);
    expect((e as ArcadeRequestError).code).toBe("SERVER_UNREACHABLE");
    expect((e as ArcadeRequestError).transient).toBe(true);
  });

  it("treats a proxy's plain-text 404 during a deploy as transient", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply("404 page not found", 404, "text/plain")));
    const e = (await postArcade("/api/x").catch((x: unknown) => x)) as ArcadeRequestError;
    expect(e.transient).toBe(true);
  });

  it("marks a dropped connection as NETWORK", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const e = (await postArcade("/api/x").catch((x: unknown) => x)) as ArcadeRequestError;
    expect([e.code, e.transient]).toEqual(["NETWORK", true]);
  });

  it("keeps API error codes and only retries server-side ones", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply('{"error":"BAD_TICKS"}', 422)));
    let e = (await postArcade("/api/x").catch((x: unknown) => x)) as ArcadeRequestError;
    expect([e.code, e.transient]).toEqual(["BAD_TICKS", false]);

    vi.stubGlobal("fetch", vi.fn(async () => reply('{"error":"SERVER_ERROR"}', 500)));
    e = (await postArcade("/api/x").catch((x: unknown) => x)) as ArcadeRequestError;
    expect([e.code, e.transient]).toEqual(["SERVER_ERROR", true]);

    vi.stubGlobal("fetch", vi.fn(async () => reply('{"error":"Unauthorized"}', 401)));
    e = (await postArcade("/api/x").catch((x: unknown) => x)) as ArcadeRequestError;
    expect([e.code, e.transient]).toEqual(["UNAUTHORIZED", false]);
  });
});

describe("withRetry", () => {
  it("retries transient failures, then succeeds", async () => {
    let n = 0;
    const onRetry = vi.fn();
    const out = await withRetry(
      async () => {
        if (++n < 3) throw new ArcadeRequestError("SERVER_UNREACHABLE", true);
        return "ok";
      },
      [0, 0, 0],
      onRetry,
    );
    expect(out).toBe("ok");
    expect(onRetry.mock.calls).toEqual([[1], [2]]);
  });

  it("stops at once on a final error", async () => {
    let n = 0;
    await expect(
      withRetry(async () => {
        n++;
        throw new ArcadeRequestError("BAD_LOG", false);
      }, [0, 0]),
    ).rejects.toThrow("BAD_LOG");
    expect(n).toBe(1);
  });

  it("gives up after the last pause", async () => {
    let n = 0;
    await expect(
      withRetry(async () => {
        n++;
        throw new ArcadeRequestError("NETWORK", true);
      }, [0, 0]),
    ).rejects.toThrow("NETWORK");
    expect(n).toBe(3);
  });
});

describe("describeArcadeError", () => {
  it("never shows raw parser text and keeps the run resubmittable for server trouble", () => {
    const d = describeArcadeError(new ArcadeRequestError("SERVER_UNREACHABLE", true), "finish");
    expect(d.canRetry).toBe(true);
    expect(d.message).not.toMatch(/DOCTYPE|JSON|token/i);
  });

  it("does not offer a resubmit for a rejected run", () => {
    expect(describeArcadeError(new ArcadeRequestError("TOO_FAST", false), "finish").canRetry).toBe(false);
  });
});
