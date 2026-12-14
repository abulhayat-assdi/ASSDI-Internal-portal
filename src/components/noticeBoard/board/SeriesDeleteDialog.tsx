"use client";

import { Repeat } from "lucide-react";

/** "Delete only this occurrence, or this and the following ones?" */
export default function SeriesDeleteDialog({
    title,
    busy,
    onChoose,
    onClose,
}: {
    title: string;
    busy: boolean;
    onChoose(scope: "this" | "following"): void;
    onClose(): void;
}) {
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 print:hidden" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Delete a repeating program"
                className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
                    <Repeat className="h-6 w-6 text-red-600" />
                </div>
                <h3 className="no-gradient text-center text-lg font-bold text-slate-900">Delete a repeating program</h3>
                <p className="mt-1 text-center text-sm text-slate-500">
                    &ldquo;{title}&rdquo; is part of a series. Which ones do you want to delete?
                </p>
                <div className="mt-5 grid gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onChoose("this")}
                        className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                        Only this one
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onChoose("following")}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                        This and all following
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onClose}
                        className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
                    >
                        Keep them
                    </button>
                </div>
            </div>
        </div>
    );
}
