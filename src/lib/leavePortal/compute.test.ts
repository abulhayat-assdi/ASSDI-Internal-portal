import { describe, it, expect } from "vitest";
import {
    buildResumeUrl,
    buildSsoUrl,
    computeFieldTrips,
    computeLeaveDays,
    computePresence,
    decideExistingProfile,
    dhakaDay,
    dhakaDaysBetween,
    leavePortalRoleFor,
    normalizeBdMobile,
    pairScans,
    roleHome,
    type LpLeaveRow,
    type LpProfileRow,
    type LpScanRow,
} from "./compute";

// Dhaka = UTC+6. "2026-12-10T10:00:00+06:00" etc.
const d = (s: string) => `${s}+06:00`;
const leave = (id: string, student: string, start: string, end: string, extra: Partial<LpLeaveRow> = {}): LpLeaveRow => ({
    id, student_id: student, status: "approved", official: false, reason: "r", start_at: new Date(d(start)).toISOString(), end_at: new Date(d(end)).toISOString(), ...extra,
});
let sid = 0;
const scan = (student: string, leaveId: string | null, action: "ENTRY" | "EXIT", at: string): LpScanRow => ({
    id: ++sid, student_id: student, leave_id: leaveId, action, scanned_at: new Date(d(at)).toISOString(),
});

describe("normalizeBdMobile", () => {
    it("accepts common Bangladesh formats", () => {
        expect(normalizeBdMobile("01711-000000")).toBe("01711000000");
        expect(normalizeBdMobile("+8801711000000")).toBe("01711000000");
        expect(normalizeBdMobile("8801711000000")).toBe("01711000000");
        expect(normalizeBdMobile("008801711000000")).toBe("01711000000");
        expect(normalizeBdMobile("1711000000")).toBe("01711000000");
        expect(normalizeBdMobile(" 017 1100 0000 ")).toBe("01711000000");
        expect(normalizeBdMobile("০১৭১১০০০০০০")).toBe("01711000000");
    });
    it("takes the first valid number from a list", () => {
        expect(normalizeBdMobile("0123, 01811000000")).toBe("01811000000");
        expect(normalizeBdMobile("01711000000 / 01811000000")).toBe("01711000000");
    });
    it("rejects invalid numbers", () => {
        expect(normalizeBdMobile("")).toBeNull();
        expect(normalizeBdMobile(null)).toBeNull();
        expect(normalizeBdMobile("01211000000")).toBeNull(); // 012 is not a mobile operator
        expect(normalizeBdMobile("0171100000")).toBeNull();
        expect(normalizeBdMobile("017110000001")).toBeNull();
    });
});

describe("role mapping + SSO url", () => {
    it("student→student, teacher→teacher, admin→incharge; super admin and impersonation refused", () => {
        expect(leavePortalRoleFor({ role: "student" })).toBe("student");
        expect(leavePortalRoleFor({ role: "teacher" })).toBe("teacher");
        expect(leavePortalRoleFor({ role: "admin" })).toBe("incharge");
        expect(leavePortalRoleFor({ role: "super_admin" })).toBeNull();
        expect(leavePortalRoleFor({ role: "admin", impersonatedBy: "sa@x" })).toBeNull();
        expect(leavePortalRoleFor({ role: "guest" })).toBeNull();
    });
    it("builds the /sso url", () => {
        expect(roleHome("incharge")).toBe("/incharge");
        const url = new URL(buildSsoUrl("https://leave.example/", "abc+/=", "teacher"));
        expect(url.origin + url.pathname).toBe("https://leave.example/sso");
        expect(url.searchParams.get("token_hash")).toBe("abc+/=");
        expect(url.searchParams.get("type")).toBe("magiclink");
        expect(url.searchParams.get("next")).toBe("/teacher");
    });
});

describe("Dhaka days", () => {
    it("uses UTC+6", () => {
        expect(dhakaDay(new Date("2026-12-10T18:30:00Z"))).toBe("2026-12-11");
        expect(dhakaDay(new Date("2026-12-10T17:59:00Z"))).toBe("2026-12-10");
    });
    it("lists every touched day; midnight end does not add a day", () => {
        expect(dhakaDaysBetween(new Date(d("2026-12-10T22:00:00")), new Date(d("2026-12-12T08:00:00")))).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
        expect(dhakaDaysBetween(new Date(d("2026-12-10T22:00:00")), new Date(d("2026-12-11T00:00:00")))).toEqual(["2026-12-10"]);
    });
});

describe("pairScans", () => {
    it("pairs EXIT with the next ENTRY per student and leaves the last exit open", () => {
        const pairs = pairScans([
            scan("a", "L1", "EXIT", "2026-12-10T10:00:00"),
            scan("b", "L2", "EXIT", "2026-12-10T10:05:00"),
            scan("a", "L1", "ENTRY", "2026-12-10T11:30:00"),
            scan("a", "L1", "EXIT", "2026-12-10T12:00:00"),
        ]);
        expect(pairs.map((p) => [p.studentId, p.entryAt === null])).toEqual([["a", false], ["b", true], ["a", true]]);
        expect((pairs[0].entryAt!.getTime() - pairs[0].exitAt.getTime()) / 60000).toBe(90);
    });
});

describe("computePresence", () => {
    const at = new Date(d("2026-12-10T11:00:00"));
    it("covering leave + last scan EXIT → away; official → FIELD", () => {
        const leaves = [
            leave("L1", "a", "2026-12-10T09:00:00", "2026-12-10T13:00:00"),
            leave("L2", "b", "2026-12-10T09:00:00", "2026-12-10T17:00:00", { official: true }),
        ];
        const scans = [scan("a", "L1", "EXIT", "2026-12-10T09:30:00"), scan("b", "L2", "EXIT", "2026-12-10T08:50:00")];
        const p = computePresence(leaves, scans, at);
        expect(p.get("a")).toBe("EXCUSED");
        expect(p.get("b")).toBe("FIELD");
    });
    it("approved and covering but not scanned out yet → still on leave (matches On Leave Today)", () => {
        const p = computePresence(
            [
                leave("L1", "a", "2026-12-10T09:00:00", "2026-12-10T13:00:00"),
                leave("L2", "b", "2026-12-10T09:00:00", "2026-12-10T17:00:00", { official: true }),
            ],
            // b came back from an earlier leave before this one began: still counts as away now.
            [scan("b", "L0", "ENTRY", "2026-12-10T08:00:00")],
            at,
        );
        expect(p.get("a")).toBe("EXCUSED");
        expect(p.get("b")).toBe("FIELD");
    });
    it("leave not started yet at `at` → not away", () => {
        const p = computePresence([leave("L1", "a", "2026-12-10T14:00:00", "2026-12-10T18:00:00")], [], at);
        expect(p.size).toBe(0);
    });
    it("back already (last scan ENTRY) → not away", () => {
        const p = computePresence(
            [leave("L1", "a", "2026-12-10T09:00:00", "2026-12-10T13:00:00", { status: "completed" })],
            [scan("a", "L1", "EXIT", "2026-12-10T09:30:00"), scan("a", "L1", "ENTRY", "2026-12-10T10:30:00")],
            at,
        );
        expect(p.size).toBe(0);
    });
    it("uses scan history as of `at` (past moments), ignoring later scans", () => {
        const leaves = [leave("L1", "a", "2026-12-10T09:00:00", "2026-12-10T13:00:00", { status: "completed" })];
        const scans = [scan("a", "L1", "EXIT", "2026-12-10T09:30:00"), scan("a", "L1", "ENTRY", "2026-12-10T12:30:00")];
        expect(computePresence(leaves, scans, at).get("a")).toBe("EXCUSED");
    });
    it("window not covering `at` (late, still outside) → LATE; rejected leaves ignored", () => {
        const late = computePresence(
            [leave("L1", "a", "2026-12-10T07:00:00", "2026-12-10T10:00:00")],
            [scan("a", "L1", "EXIT", "2026-12-10T07:30:00")],
            at,
        );
        expect(late.get("a")).toBe("LATE");
        const rejected = computePresence(
            [leave("L1", "a", "2026-12-10T09:00:00", "2026-12-10T13:00:00", { status: "rejected" })],
            [scan("a", null, "EXIT", "2026-12-10T09:30:00")],
            at,
        );
        expect(rejected.size).toBe(0);
    });
});

describe("computeLeaveDays", () => {
    it("counts days actually outside on personal leave, clipped to the leave end and the range", () => {
        const leaves = [
            leave("L1", "a", "2026-12-09T18:00:00", "2026-12-11T20:00:00"),
            leave("L2", "a", "2026-12-12T09:00:00", "2026-12-12T17:00:00", { official: true }),
            leave("L3", "b", "2026-12-10T09:00:00", "2026-12-10T12:00:00"),
        ];
        const scans = [
            scan("a", "L1", "EXIT", "2026-12-09T18:30:00"),
            scan("a", "L1", "ENTRY", "2026-12-13T09:00:00"), // 2 days late: 12th and 13th not excused
            scan("a", "L2", "EXIT", "2026-12-12T10:00:00"),
        ];
        const days = computeLeaveDays(leaves, scans, "2026-12-10", "2026-12-14");
        expect([...days.get("a")!].sort()).toEqual(["2026-12-10", "2026-12-11"]);
        expect(days.has("b")).toBe(false); // approved but never left
    });
});

describe("computeFieldTrips", () => {
    it("lists official EXIT→ENTRY trips with minutes; open trip counts to now", () => {
        const leaves = [
            leave("F1", "a", "2026-12-10T09:00:00", "2026-12-10T17:00:00", { official: true, reason: "Market visit" }),
            leave("P1", "a", "2026-12-11T09:00:00", "2026-12-11T17:00:00"),
        ];
        const scans = [
            scan("a", "F1", "EXIT", "2026-12-10T09:10:00"),
            scan("a", "F1", "ENTRY", "2026-12-10T11:40:00"),
            scan("a", "F1", "EXIT", "2026-12-10T14:00:00"),
        ];
        const now = new Date(d("2026-12-10T15:00:00"));
        const trips = computeFieldTrips(leaves, scans, "2026-12-10", "2026-12-11", now);
        expect(trips.map((t) => [t.date, t.minutes, t.entryAt === null, t.reason])).toEqual([
            ["2026-12-10", 150, false, "Market visit"],
            ["2026-12-10", 60, true, "Market visit"],
        ]);
        expect(computeFieldTrips(leaves, scans, "2026-12-11", "2026-12-11", now)).toEqual([]);
    });
});

describe("buildSsoUrl target", () => {
    it("staff can land on the display, students never", () => {
        expect(new URL(buildSsoUrl("https://lp.example", "t", "incharge", "display")).searchParams.get("next")).toBe("/display");
        expect(new URL(buildSsoUrl("https://lp.example", "t", "teacher", "display")).searchParams.get("next")).toBe("/display");
        expect(new URL(buildSsoUrl("https://lp.example", "t", "student", "display")).searchParams.get("next")).toBe("/student");
    });
});

describe("computePresence overdue", () => {
    it("still outside after the leave ended → LATE; came back → nothing; inside the window → EXCUSED", () => {
        const l = leave("L1", "s1", "2026-12-14T15:00:00", "2026-12-14T21:00:00");
        const at = new Date(d("2026-12-14T21:30:00"));
        expect(computePresence([l], [scan("s1", "L1", "EXIT", "2026-12-14T15:20:00")], at).get("s1")).toBe("LATE");
        expect(computePresence([l], [scan("s1", "L1", "EXIT", "2026-12-14T15:20:00"), scan("s1", "L1", "ENTRY", "2026-12-14T21:10:00")], at).has("s1")).toBe(false);
        expect(computePresence([l], [scan("s1", "L1", "EXIT", "2026-12-14T15:20:00")], new Date(d("2026-12-14T18:00:00"))).get("s1")).toBe("EXCUSED");
    });
});

describe("buildResumeUrl", () => {
    it("carries uid, next and the retry launcher, never a token", () => {
        const u = new URL(buildResumeUrl("https://lp.example/", "uid-1", "incharge", "https://x.tasm-skill.asf.bd/api/leave-portal/launch?as=staff&fresh=1", "display"));
        expect(u.pathname).toBe("/sso");
        expect(u.searchParams.get("uid")).toBe("uid-1");
        expect(u.searchParams.get("next")).toBe("/display");
        expect(u.searchParams.get("retry")).toContain("fresh=1");
        expect(u.searchParams.has("token_hash")).toBe(false);
        expect(new URL(buildResumeUrl("https://lp.example", "u", "student", "r", "display")).searchParams.get("next")).toBe("/student");
    });
});

describe("decideExistingProfile", () => {
    const base: LpProfileRow = { id: "p", role: "student", status: "active", full_name: "Abdul Karim", mobile: "01711000000", course_id: 3, batch_id: 30, roll_number: "5" };
    const target = { kind: "student" as const, name: "abdul  karim", roll: "5", lpCourseId: 3, lpBatchId: 31, targetBatchActive: true, rollTakenInTarget: false };

    it("same batch, same roll or name → clean link", () => {
        expect(decideExistingProfile({ ...base, batch_id: 31 }, { ...target })).toEqual({ action: "link", warnings: [] });
        expect(decideExistingProfile({ ...base, batch_id: 31, roll_number: "9" }, { ...target })).toEqual({ action: "link", warnings: [] });
        expect(decideExistingProfile({ ...base, batch_id: 31 }, { ...target, name: "Someone Else" })).toEqual({ action: "link", warnings: [] });
    });
    it("same batch, shared phone (other roll and name) → refuse", () => {
        expect(decideExistingProfile({ ...base, batch_id: 31 }, { ...target, roll: "7", name: "Rahim Uddin" }).action).toBe("refuse");
    });
    it("same person, old batch expired → move", () => {
        expect(decideExistingProfile(base, { ...target, currentBatchActive: false }).action).toBe("move");
    });
    it("another batch that cannot be moved → refuse", () => {
        for (const t of [{ ...target, currentBatchActive: true }, { ...target, currentBatchActive: false, name: "Someone Else" }, { ...target, currentBatchActive: false, rollTakenInTarget: true }]) {
            expect(decideExistingProfile(base, t).action).toBe("refuse");
        }
    });
    it("never crosses the student/staff line", () => {
        expect(decideExistingProfile({ ...base, role: "teacher" }, target).action).toBe("refuse");
        expect(decideExistingProfile(base, { kind: "teacher", name: "x", lpCourseId: 3 }).action).toBe("refuse");
        expect(decideExistingProfile({ ...base, role: "guard" }, { kind: "incharge", name: "x", lpCourseId: 3 }).action).toBe("refuse");
    });
    it("never links staff to an admin, super admin or another staff role", () => {
        expect(decideExistingProfile({ ...base, role: "admin" }, { kind: "incharge", name: "Abdul Karim", lpCourseId: 3, staffCourseIds: [3] }).action).toBe("refuse");
        expect(decideExistingProfile({ ...base, role: "incharge", is_super_admin: true }, { kind: "incharge", name: "Abdul Karim", lpCourseId: 3 }).action).toBe("refuse");
        expect(decideExistingProfile({ ...base, role: "incharge" }, { kind: "teacher", name: "Abdul Karim", lpCourseId: 3, staffCourseIds: [3] }).action).toBe("refuse");
    });
    it("staff of another course: same name → link with warning, other name → refuse", () => {
        const same = decideExistingProfile({ ...base, role: "teacher", course_id: 2 }, { kind: "teacher", name: "Abdul Karim", lpCourseId: 3, staffCourseIds: [2] });
        expect(same.action).toBe("link");
        if (same.action === "link") expect(same.warnings).toHaveLength(1);
        expect(decideExistingProfile({ ...base, role: "teacher", course_id: 2 }, { kind: "teacher", name: "Other Person", lpCourseId: 3, staffCourseIds: [2] }).action).toBe("refuse");
    });
    it("staff already in the course → link; inactive → warning", () => {
        expect(decideExistingProfile({ ...base, role: "teacher", course_id: 2 }, { kind: "teacher", name: "x", lpCourseId: 3, staffCourseIds: [2, 3] })).toEqual({ action: "link", warnings: [] });
        const r = decideExistingProfile({ ...base, role: "teacher", course_id: 3, status: "pending" }, { kind: "teacher", name: "x", lpCourseId: 3 });
        expect(r.action).toBe("link");
        if (r.action === "link") expect(r.warnings).toHaveLength(1);
    });
});
