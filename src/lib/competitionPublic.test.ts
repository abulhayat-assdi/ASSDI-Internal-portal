import { describe, expect, it } from "vitest";
import { buildPublicCompetitionReport } from "./competitionPublic";
import { formState, parsePeriod, reportWindowError } from "./competitions";

const schema = [
  { id: "d", type: "date" },
  { id: "s", mapping: "sales" },
  { id: "p", mapping: "profit" },
  { id: "c", mapping: "cups_sold" },
  { id: "note", type: "long_text" },
];
const row = (type: string, teamName: string | null, rollNumber: string, studentName: string, data: object) => ({
  type,
  teamName,
  rollNumber,
  studentName,
  data,
  reportDate: null,
  submittedAt: new Date("2026-12-12T05:00:00Z"),
});
const competition = {
  title: "Battle of Cups",
  description: null,
  batchName: "B1",
  schema,
  isActive: true,
  startDate: new Date("2026-12-10T00:00:00+06:00"),
  endDate: new Date("2026-12-12T23:59:59.999+06:00"),
  publicShowNames: false,
  secret: "leak-me",
  submissions: [
    row("team", "Alpha", "9001", "Lead A", {
      d: "2026-12-10", s: "100", p: "20", c: "10", note: "private note", absentRolls: ["9003"],
    }),
    row("team", "Beta", "9002", "Lead B", { d: "2026-12-11", s: 300, p: 50, c: 30 }),
    row("team", "Alpha", "9001", "Lead A", { d: "2026-12-11", s: "50", p: "bad", c: 5 }),
    row("individual", null, "9001", "Lead A", { d: "2026-12-10", c: 7, s: 999 }),
  ],
};
const groups = [{ id: "g", groupName: "Alpha", members: [{ roll: "9001", name: "Lead A" }] }];

describe("public competition report", () => {
  it("totals team rows only and ranks by sales plus profit", () => {
    const r = buildPublicCompetitionReport(competition, groups);
    expect(r.totals).toMatchObject({ sales: 450, profit: 70, cups: 45 });
    expect(r.teams.map((t) => [t.name, t.score, t.daysActive])).toEqual([
      ["Beta", 350, 1],
      ["Alpha", 170, 2],
    ]);
    expect(r.daily).toEqual([
      { date: "2026-12-10", dailySales: 100, cumulative: 100 },
      { date: "2026-12-11", dailySales: 350, cumulative: 450 },
    ]);
  });
  it("never sends names, rolls, notes or stray columns by default", () => {
    const text = JSON.stringify(buildPublicCompetitionReport(competition, groups));
    for (const secret of ["Lead A", "Lead B", "9001", "9002", "9003", "private note", "leak-me"])
      expect(text).not.toContain(secret);
  });
  it("adds names, still without rolls, when staff allow it", () => {
    const r = buildPublicCompetitionReport({ ...competition, publicShowNames: true }, groups);
    expect(r.individuals).toEqual([{ name: "Lead A", team: "Alpha", cups: 7, packets: 0, score: 7 }]);
    expect(JSON.stringify(r)).not.toContain("9001");
  });
});

describe("competition period", () => {
  it("stores whole Dhaka days, so the last day is still running", () => {
    const p = parsePeriod({ startDate: "2026-12-10", endDate: "2026-12-12" });
    expect(p).toEqual({ startDate: competition.startDate, endDate: competition.endDate });
    expect(formState(competition, "2026-12-12")).toBe("running");
    expect(formState(competition, "2026-12-13")).toBe("ended");
  });
  it("clears the end date, keeps omitted dates and refuses a backwards range", () => {
    expect(parsePeriod({ endDate: "" }, competition)).toEqual({ endDate: null });
    expect(parsePeriod({}, competition)).toEqual({});
    expect(parsePeriod({ endDate: "2026-12-09" }, competition)).toHaveProperty("error");
    expect(parsePeriod({ startDate: "2026-12-20" }, competition)).toHaveProperty("error");
    expect(parsePeriod({ startDate: "nope" })).toHaveProperty("error");
  });
  it("limits report days only once an end date is set", () => {
    expect(reportWindowError(competition, "2026-12-11", "2026-12-12")).toBeNull();
    expect(reportWindowError(competition, "2026-12-09", "2026-12-12")).toContain("within the competition");
    expect(reportWindowError(competition, "2026-12-12", "2026-12-13")).toContain("ended");
    expect(reportWindowError(competition, "2026-12-09", "2026-12-09")).toContain("starts on");
    expect(reportWindowError({ ...competition, endDate: null }, "2026-12-01", "2026-12-12")).toBeNull();
  });
});
