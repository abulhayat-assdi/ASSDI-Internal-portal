"use client";

import { FORM_STATE_LABELS, formatReportDate, formState, periodError } from "@/lib/competitions";

const dayStart = (v: string) => new Date(`${v}T00:00:00+06:00`);

/** Start and end date of a form competition, with the status they lead to. */
export default function PeriodFields({
  startDate,
  endDate,
  isActive = true,
  endRequired = false,
  onStart,
  onEnd,
}: {
  startDate: string;
  endDate: string;
  isActive?: boolean;
  endRequired?: boolean;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
}) {
  const error = startDate && endDate ? periodError(startDate, endDate) : null;
  const state =
    startDate && !error
      ? formState({ isActive, startDate: dayStart(startDate), endDate: endDate ? dayStart(endDate) : null })
      : null;
  const input =
    "w-full border rounded-md p-2 bg-white focus:ring-2 focus:ring-emerald-500 outline-none text-slate-900 font-medium";
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block text-sm font-medium">
          <span className="block mb-1">
            Start date <span className="text-red-500">*</span>
          </span>
          <input type="date" required className={input} value={startDate} onChange={(e) => onStart(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          <span className="block mb-1">End date {endRequired && <span className="text-red-500">*</span>}</span>
          <input
            type="date"
            required={endRequired}
            min={startDate || undefined}
            className={input}
            value={endDate}
            onChange={(e) => onEnd(e.target.value)}
          />
        </label>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      ) : (
        <p className="text-sm text-slate-600">
          {state && (
            <>
              Status today: <strong>{FORM_STATE_LABELS[state]}</strong>.{" "}
            </>
          )}
          {!isActive
            ? "It was closed by hand in Form Status."
            : endDate
              ? `Students can submit until the end of ${formatReportDate(endDate)}.`
              : endRequired
                ? "Choose the last day students can submit."
                : "Without an end date it stays Running until you close it."}
        </p>
      )}
    </div>
  );
}
