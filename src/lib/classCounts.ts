import { compareBatchNames } from "./batchOptions";

/** One class from Teacher Attendance. */
export interface ClassCountLog {
    batchId: string;
    subjectName: string;
    /** What the teacher wrote as the class topic. */
    topic: string;
}

export interface SubjectClassCount {
    subjectName: string;
    classCount: number;
    topics: { topic: string; classCount: number }[];
}

export interface BatchClassCounts {
    batchName: string;
    totalClasses: number;
    subjects: SubjectClassCount[];
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Classes taken per batch and subject: every Teacher Attendance entry is one
 * class. Most classes first; a batch without entries stays, with no subjects.
 * `logs` are expected oldest first, which is the order topics are listed in.
 */
export function countClasses(batches: { id: string; name: string }[], logs: ClassCountLog[]): BatchClassCounts[] {
    const byBatch = new Map(batches.map((b) => [b.id, new Map<string, SubjectClassCount>()]));
    for (const log of logs) {
        const subjects = byBatch.get(log.batchId);
        if (!subjects) continue;
        const subjectName = clean(log.subjectName);
        // By name, so a subject deleted and added again stays one row.
        const key = subjectName.toLowerCase();
        let row = subjects.get(key);
        if (!row) subjects.set(key, (row = { subjectName, classCount: 0, topics: [] }));
        row.classCount++;
        const topic = clean(log.topic);
        const same = row.topics.find((t) => t.topic.toLowerCase() === topic.toLowerCase());
        if (same) same.classCount++;
        else row.topics.push({ topic, classCount: 1 });
    }
    return batches
        .map((b) => {
            const subjects = [...byBatch.get(b.id)!.values()].sort(
                (x, y) => y.classCount - x.classCount || x.subjectName.localeCompare(y.subjectName),
            );
            return { batchName: b.name, totalClasses: subjects.reduce((n, s) => n + s.classCount, 0), subjects };
        })
        .sort((a, b) => compareBatchNames(a.batchName, b.batchName));
}
