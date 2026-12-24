"use client";

import { useEffect, useMemo, useState } from "react";
import { runningBatchNames, type BatchOption } from "@/lib/batchOptions";
import { getBatchOptions } from "@/services/batchInfoService";

/** The course's batches. `running` is null until they load, or if loading fails. */
export function useBatchOptions(): { batches: BatchOption[]; running: string[] | null } {
    const [batches, setBatches] = useState<BatchOption[] | null>(null);
    useEffect(() => {
        let alive = true;
        getBatchOptions()
            .then((list) => alive && setBatches(list))
            .catch((e) => console.error("Could not load batches:", e));
        return () => {
            alive = false;
        };
    }, []);
    return useMemo(() => ({ batches: batches ?? [], running: batches && runningBatchNames(batches) }), [batches]);
}
