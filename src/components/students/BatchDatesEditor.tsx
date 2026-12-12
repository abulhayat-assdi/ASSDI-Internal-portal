"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Button from "@/components/ui/Button";
import { BATCH_END_DATE_LABEL, BATCH_START_DATE_LABEL, type BatchDateRecord } from "@/lib/batchDates";
import { updateBatchDates } from "@/services/batchInfoService";

export default function BatchDatesEditor({ batch, onClose, onSaved }: {
    batch: BatchDateRecord;
    onClose: () => void;
    onSaved: (batch: BatchDateRecord) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        setSaving(true);
        setError("");
        try {
            const updated = await updateBatchDates(batch.name, {
                startDate: String(values.get("startDate") || "") || null,
                endDate: String(values.get("endDate") || "") || null,
            });
            onSaved(updated);
        } catch (error) {
            setError(error instanceof Error ? error.message : "Could not save batch dates.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <dialog
            ref={dialog}
            aria-labelledby="batch-dates-title"
            onCancel={event => {
                event.preventDefault();
                if (!saving) onClose();
            }}
            className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-gray-200 bg-white p-5 shadow-xl backdrop:bg-black/50"
        >
            <h2 id="batch-dates-title" className="text-lg font-bold text-gray-900">Edit dates for {batch.name}</h2>
            <form onSubmit={save} className="mt-4 space-y-4">
                <fieldset disabled={saving} className="space-y-3">
                    <label className="block text-sm font-medium text-gray-700">
                        {BATCH_START_DATE_LABEL}
                        <input type="date" name="startDate" defaultValue={batch.startDate ?? ""} max="9999-12-31"
                            className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
                    </label>
                    <label className="block text-sm font-medium text-gray-700">
                        {BATCH_END_DATE_LABEL}
                        <input type="date" name="endDate" defaultValue={batch.endDate ?? ""} max="9999-12-31"
                            className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
                    </label>
                </fieldset>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
                    <Button size="sm" type="submit" disabled={saving}>{saving ? "Saving…" : "Save Dates"}</Button>
                </div>
            </form>
        </dialog>
    );
}
