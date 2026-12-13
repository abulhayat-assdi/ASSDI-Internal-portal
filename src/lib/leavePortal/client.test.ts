import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const KEY = "eyJhbGciOiJIUzI1NiJ9.service-role-secret-payload-xyz.signature-abcdefghij";

beforeEach(() => {
    process.env.LEAVE_PORTAL_SUPABASE_URL = "https://lp.example.supabase.co/";
    process.env.LEAVE_PORTAL_SERVICE_ROLE_KEY = KEY;
});
afterEach(() => {
    vi.unstubAllGlobals();
});

function respond(status: number, body: unknown) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

describe("leave portal client", () => {
    it("sends the service key as apikey + Bearer and reads generate_link (top-level shape)", async () => {
        const fetchMock = respond(200, { id: "u1", email: "01711000000@leave.assunnahfoundation.org", hashed_token: "h123", verification_type: "magiclink" });
        const { adminGenerateMagicLink } = await import("./client");
        const link = await adminGenerateMagicLink("01711000000@leave.assunnahfoundation.org");
        expect(link).toEqual({ userId: "u1", hashedToken: "h123", verificationType: "magiclink" });
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("https://lp.example.supabase.co/auth/v1/admin/generate_link");
        const h = init.headers as Record<string, string>;
        expect(h.apikey).toBe(KEY);
        expect(h.Authorization).toBe(`Bearer ${KEY}`);
        expect(JSON.parse(String(init.body))).toEqual({ type: "magiclink", email: "01711000000@leave.assunnahfoundation.org" });
    });

    it("also reads the supabase-js shape { properties, user }", async () => {
        respond(200, { properties: { hashed_token: "h9", verification_type: "magiclink" }, user: { id: "u9" } });
        const { adminGenerateMagicLink } = await import("./client");
        expect((await adminGenerateMagicLink("x@y")).hashedToken).toBe("h9");
    });

    it("errors never contain the key", async () => {
        respond(401, { message: `bad key ${KEY}` });
        const { select, LeavePortalError } = await import("./client");
        const err = await select("profiles", { select: "id" }).catch((e) => e);
        expect(err).toBeInstanceOf(LeavePortalError);
        expect(err.status).toBe(401);
        expect(String(err.message)).not.toContain(KEY);
    });

    it("is not_configured without env", async () => {
        delete process.env.LEAVE_PORTAL_SERVICE_ROLE_KEY;
        const { select } = await import("./client");
        await expect(select("profiles", {})).rejects.toMatchObject({ kind: "not_configured" });
    });

    it("pages past the 1000-row cap", async () => {
        const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response(JSON.stringify(page(1000)), { status: 200 }))
            .mockResolvedValueOnce(new Response(JSON.stringify(page(5)), { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        const { selectIn } = await import("./client");
        const rows = await selectIn("scan_logs", "student_id", ["a", "b"], [["select", "id"]]);
        expect(rows).toHaveLength(1005);
        expect(String(fetchMock.mock.calls[1][0])).toContain("offset=1000");
        expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain('student_id=in.("a","b")');
    });
});
