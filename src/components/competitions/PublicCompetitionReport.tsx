"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { FORM_STATE_LABELS, formatReportDate, formatTaka } from "@/lib/competitions";
import type { PublicCompetitionReport as Report } from "@/lib/competitionPublic";

const loading = () => (
  <div className="h-64 flex items-center justify-center text-slate-400 text-sm">Loading charts…</div>
);
const LeaderboardBarCharts = dynamic(() => import("./LeaderboardBarCharts"), { ssr: false, loading });
const SalesTrendCharts = dynamic(() => import("./SalesTrendCharts"), { ssr: false, loading });

const MEDALS = ["🥇", "🥈", "🥉"];
const STATE_STYLE: Record<string, string> = {
  running: "bg-emerald-50 text-emerald-800 border-emerald-200",
  scheduled: "bg-sky-50 text-sky-800 border-sky-200",
  ended: "bg-slate-100 text-slate-700 border-slate-300",
};
const th = "px-5 py-3.5 whitespace-nowrap";
const td = "px-5 py-4 whitespace-nowrap";
const card = "bg-white border border-slate-200 rounded-2xl shadow-sm mb-8 overflow-hidden";

export default function PublicCompetitionReport({ token }: { token: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/competitions/public/${token}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setReport(d);
      setError("");
    } catch (e: any) {
      setError(e.message || "Could not load the results. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  if (!report)
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        {error ? (
          <div role="alert" className="bg-white border border-slate-200 p-8 rounded-2xl text-center max-w-md shadow-sm">
            <h1 className="text-xl font-bold text-slate-800">Results not available</h1>
            <p className="text-sm text-slate-500 mt-2">{error}</p>
          </div>
        ) : (
          <p role="status" className="text-slate-600 text-sm">
            Loading results…
          </p>
        )}
      </main>
    );

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const sheet = (name: string, rows: object[]) =>
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), name);
    sheet(
      "Team Leaderboard",
      report.teams.map((t, i) => ({
        Rank: i + 1,
        Team: t.name,
        ...Object.fromEntries(columns.map(([key, label, money]) => [money ? `${label} (Tk)` : label, t[key]])),
        Score: t.score,
        "Days Active": t.daysActive,
      })),
    );
    if (report.individuals)
      sheet(
        "Individual Leaderboard",
        report.individuals.map((p, i) => ({
          Rank: i + 1,
          Name: p.name,
          Team: p.team,
          "Cups Sold": p.cups,
          "Packets Sold": p.packets,
          Score: p.score,
        })),
      );
    sheet(
      "Daily Sales",
      report.daily.map((d) => ({ Date: d.date, "Sales (Tk)": d.dailySales })),
    );
    XLSX.writeFile(wb, `${report.title.replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")}_Results.xlsx`);
  };

  const button = "px-4 py-2.5 rounded-xl text-sm font-semibold border transition disabled:opacity-50";
  const columns = (
    [
      ["cups", "Cups Sold", false],
      ["cupRevenue", "Cup Revenue", true],
      ["packets", "Packets Sold", false],
      ["packetRevenue", "Packet Revenue", true],
      ["sales", "Total Sales", true],
      ["profit", "Total Profit", true],
    ] as const
  ).filter(([key]) => report.tracked.includes(key));
  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-4 sm:p-6 md:p-8">
      <div className="max-w-7xl mx-auto">
        <header className="bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl shadow-sm flex flex-col lg:flex-row justify-between lg:items-center gap-5 mb-8">
          <div>
            <span
              className={`inline-block px-3 py-1 rounded-full border text-xs font-bold ${STATE_STYLE[report.state]}`}
            >
              {FORM_STATE_LABELS[report.state]}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-2">{report.title}</h1>
            {report.description && <p className="text-sm text-slate-600 mt-1">{report.description}</p>}
            <p className="text-sm text-slate-500 mt-1.5">
              {report.batchName && (
                <>
                  Batch: <strong>{report.batchName}</strong> ·{" "}
                </>
              )}
              {report.endDate
                ? `${formatReportDate(report.startDate)} – ${formatReportDate(report.endDate)}`
                : `From ${formatReportDate(report.startDate)}`}
              {" · "}Updated {new Date(report.generatedAt).toLocaleTimeString()}
            </p>
            {error && (
              <p role="alert" className="text-sm font-medium text-red-700 mt-2">
                {error}
              </p>
            )}
          </div>
          <div className="flex gap-3">
            <button
              onClick={exportExcel}
              className={`${button} bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700`}
            >
              Export Excel
            </button>
            <button
              onClick={load}
              disabled={busy}
              className={`${button} bg-white border-slate-300 text-slate-700 hover:bg-slate-50`}
            >
              {busy ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </header>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 mb-8">
          {[
            ["Total Sales", formatTaka(report.totals.sales)],
            ["Total Profit", formatTaka(report.totals.profit)],
            ["Top Team", report.teams[0]?.name || "—"],
            ["Teams", report.teams.length],
          ].map(([label, value]) => (
            <div key={label} className="bg-white border border-slate-200 p-4 sm:p-5 rounded-2xl shadow-sm">
              <p className="text-slate-500 text-xs font-bold">{label}</p>
              <p className="text-xl sm:text-2xl font-black text-slate-900 truncate mt-1">{value}</p>
            </div>
          ))}
        </div>

        <section className={card}>
          <h2 className="bg-slate-50 px-6 py-4 border-b border-slate-200 text-lg font-bold">Team Leaderboard</h2>
          {report.teams.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No team report has been submitted yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs font-bold text-slate-600 bg-slate-100">
                  <tr>
                    <th className={th}>Rank</th>
                    <th className={th}>Team</th>
                    {columns.map(([key, label]) => (
                      <th key={key} className={`${th} text-right`}>
                        {label}
                      </th>
                    ))}
                    <th className={`${th} text-right`}>Score</th>
                    <th className={`${th} text-right`}>Days Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.teams.map((t, i) => (
                    <tr key={t.name} className={i < 3 ? "bg-amber-50/40" : ""}>
                      <td className={`${td} font-bold`}>
                        {MEDALS[i] ? <span className="text-xl">{MEDALS[i]}</span> : i + 1}
                      </td>
                      <td className={`${td} font-bold text-slate-900`}>{t.name}</td>
                      {columns.map(([key, , money]) => (
                        <td key={key} className={`${td} text-right ${key === "sales" || key === "profit" ? "font-bold text-emerald-800" : ""}`}>
                          {money ? formatTaka(t[key]) : t[key].toLocaleString()}
                        </td>
                      ))}
                      <td className={`${td} text-right font-black text-amber-700`}>{t.score.toFixed(1)}</td>
                      <td className={`${td} text-right`}>{t.daysActive}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {report.individuals && report.individuals.length > 0 && (
          <section className={card}>
            <h2 className="bg-slate-50 px-6 py-4 border-b border-slate-200 text-lg font-bold">
              Individual Leaderboard
            </h2>
            <div className="overflow-auto max-h-[28rem]">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 text-xs font-bold text-slate-600 bg-slate-100">
                  <tr>
                    <th className={th}>Rank</th>
                    <th className={th}>Name</th>
                    <th className={th}>Team</th>
                    <th className={`${th} text-right`}>Cups Sold</th>
                    <th className={`${th} text-right`}>Packets Sold</th>
                    <th className={`${th} text-right`}>Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.individuals.map((p, i) => (
                    <tr key={i}>
                      <td className={`${td} font-bold`}>{i + 1}</td>
                      <td className={`${td} font-bold text-slate-900`}>{p.name}</td>
                      <td className={td}>{p.team}</td>
                      <td className={`${td} text-right`}>{p.cups.toLocaleString()}</td>
                      <td className={`${td} text-right`}>{p.packets.toLocaleString()}</td>
                      <td className={`${td} text-right font-black`}>{p.score.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {report.teams.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <LeaderboardBarCharts teamLeaderboard={report.teams} individualLeaderboard={report.individuals || []} />
            <SalesTrendCharts
              teamLeaderboard={report.teams}
              dailyChartData={report.daily.map((d) => ({ ...d, date: formatReportDate(d.date) }))}
            />
          </div>
        )}
      </div>
    </main>
  );
}
