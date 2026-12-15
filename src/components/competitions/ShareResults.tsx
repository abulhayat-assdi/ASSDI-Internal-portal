"use client";

import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";

type Share = { token: string | null; showNames: boolean };

/** Staff control for the public results link (works without login). */
export default function ShareResults({ competitionId }: { competitionId: string }) {
  const [share, setShare] = useState<Share | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const api = `/api/competitions/${competitionId}/share`;

  useEffect(() => {
    let live = true;
    setError("");
    fetch(api, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (live) setShare(d);
      })
      .catch((e) => live && setError(e.message || "Could not load the link."));
    return () => {
      live = false;
    };
  }, [api, attempt]);

  const save = async (body: { enabled: boolean; showNames?: boolean; renew?: boolean }, done: string) => {
    setBusy(true);
    try {
      const r = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setShare(d);
      toast.success(done);
    } catch (e: any) {
      toast.error(e.message || "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const url = share?.token ? `${window.location.origin}/competitions/public/${share.token}` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied.");
    } catch {
      toast.error("Could not copy. Select the link and copy it.");
    }
  };
  const plain =
    "px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-6 mb-8 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-800">Share public results</h2>
        <p className="text-sm text-slate-500 mt-1">
          Anyone with the link sees team results and charts without logging in. Roll numbers, absences, written answers
          and procurement dues are never shown.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}{" "}
          <button onClick={() => setAttempt((n) => n + 1)} className="underline font-bold">
            Try again
          </button>
        </p>
      )}
      {!share ? (
        !error && <p className="text-sm text-slate-500">Loading link…</p>
      ) : (
        <>
          {share.token && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                readOnly
                aria-label="Public results link"
                value={url}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-sm text-slate-800 font-mono"
              />
              <button
                onClick={copy}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
              >
                Copy link
              </button>
              <a href={url} target="_blank" rel="noreferrer" className={`${plain} text-center`}>
                Open
              </a>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-600"
              checked={share.showNames}
              disabled={busy}
              onChange={(e) =>
                share.token
                  ? save({ enabled: true, showNames: e.target.checked }, "Saved.")
                  : setShare({ ...share, showNames: e.target.checked })
              }
            />
            Also show the individual leaderboard (student names)
          </label>
          <div className="flex flex-wrap gap-2">
            {!share.token ? (
              <button
                disabled={busy}
                onClick={() => save({ enabled: true, showNames: share.showNames }, "Public link is on.")}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-50"
              >
                Create public link
              </button>
            ) : (
              <>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Create a new link? The current link will stop working."))
                      save({ enabled: true, renew: true }, "New link created. The old one no longer works.");
                  }}
                  className={plain}
                >
                  Create new link
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Turn off the public link? Nobody will be able to open it."))
                      save({ enabled: false }, "Public link is off.");
                  }}
                  className="px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm font-semibold hover:bg-red-100 disabled:opacity-50"
                >
                  Turn off link
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
