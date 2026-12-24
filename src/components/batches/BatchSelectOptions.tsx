import { splitBatchNames } from "@/lib/batchOptions";

/**
 * The <option>s of a dropdown that must keep every batch (reports, records):
 * running batches on top, finished ones below, newest first.
 * `running` null means the statuses are not known, so the list stays flat.
 */
export default function BatchSelectOptions({ names, running }: { names: string[]; running: string[] | null }) {
    const option = (n: string) => (
        <option key={n} value={n}>
            {n}
        </option>
    );
    if (!running) return <>{names.map(option)}</>;
    const groups = splitBatchNames(names, running);
    return (
        <>
            {groups.running.length > 0 && <optgroup label="চলমান ব্যাচ">{groups.running.map(option)}</optgroup>}
            {groups.finished.length > 0 && <optgroup label="শেষ হওয়া ব্যাচ">{groups.finished.map(option)}</optgroup>}
        </>
    );
}
