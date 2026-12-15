import {
  effectiveReportDate,
  findGroupForRoll,
  formState,
  toReportDate,
  type GroupLike,
  type SubmissionLike,
} from "@/lib/competitions";

type Row = SubmissionLike & { studentName: string };

interface PublicSource {
  title: string;
  description: string | null;
  batchName: string | null;
  schema: unknown;
  isActive: boolean;
  startDate: Date;
  endDate: Date | null;
  publicShowNames: boolean;
  submissions: Row[];
}

const METRICS = {
  sales: "sales",
  profit: "profit",
  cups: "cups_sold",
  cupRevenue: "cup_revenue",
  packets: "packets_sold",
  packetRevenue: "packet_revenue",
} as const;
type Metric = keyof typeof METRICS;
const METRIC_KEYS = Object.keys(METRICS) as Metric[];
const zero = () => Object.fromEntries(METRIC_KEYS.map((k) => [k, 0])) as Record<Metric, number>;

// Same rule as the staff report: any row with a team name is a team report.
const isTeamRow = (s: Row) => s.type === "team" || Boolean(s.teamName?.trim());

/**
 * What anyone with the share link may see. This is an allowlist of totals:
 * raw answers, roll numbers, absences and money owed never leave the server,
 * and student names only when staff chose to show them.
 */
export function buildPublicCompetitionReport(c: PublicSource, groups: GroupLike[]) {
  const schema = (Array.isArray(c.schema) ? c.schema : []) as any[];
  const fieldOf = Object.fromEntries(
    METRIC_KEYS.map((k) => [k, schema.find((f) => f?.mapping === METRICS[k])?.id]),
  ) as Record<Metric, string | undefined>;
  const add = (into: Record<Metric, number>, row: Row) => {
    for (const k of METRIC_KEYS) {
      const id = fieldOf[k];
      into[k] += (id && Number(row.data?.[id])) || 0;
    }
  };

  const teams = new Map<string, Record<Metric, number> & { name: string; days: Set<string> }>();
  const people = new Map<string, Record<Metric, number> & { name: string; team: string }>();
  const daily = new Map<string, number>();
  const totals = zero();

  for (const row of c.submissions) {
    if (isTeamRow(row)) {
      const name = row.teamName?.trim() || "Unknown Team";
      const team = teams.get(name) ?? { name, days: new Set<string>(), ...zero() };
      teams.set(name, team);
      const day = effectiveReportDate(row, schema);
      team.days.add(day);
      add(team, row);
      add(totals, row);
      const sales = fieldOf.sales ? Number(row.data?.[fieldOf.sales]) || 0 : 0;
      daily.set(day, (daily.get(day) ?? 0) + sales);
    } else if (c.publicShowNames) {
      const person = people.get(row.rollNumber) ?? {
        name: row.studentName || "Student",
        team: findGroupForRoll(groups, row.rollNumber)?.groupName || "—",
        ...zero(),
      };
      people.set(row.rollNumber, person);
      add(person, row);
    }
  }

  let cumulative = 0;
  return {
    title: c.title,
    description: c.description,
    batchName: c.batchName,
    state: formState(c),
    startDate: toReportDate(c.startDate),
    endDate: c.endDate ? toReportDate(c.endDate) : null,
    /** Figures this form actually asks for; the page hides the others. */
    tracked: METRIC_KEYS.filter((k) => fieldOf[k]),
    totals,
    teams: Array.from(teams.values())
      .map(({ days, ...t }) => ({ ...t, score: t.sales + t.profit, daysActive: days.size }))
      .sort((a, b) => b.score - a.score),
    individuals: c.publicShowNames
      ? Array.from(people.values())
          .map((p) => ({ name: p.name, team: p.team, cups: p.cups, packets: p.packets, score: p.cups + p.packets }))
          .sort((a, b) => b.score - a.score)
      : null,
    daily: Array.from(daily.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dailySales]) => ({ date, dailySales, cumulative: (cumulative += dailySales) })),
    generatedAt: new Date().toISOString(),
  };
}

export type PublicCompetitionReport = ReturnType<typeof buildPublicCompetitionReport>;
