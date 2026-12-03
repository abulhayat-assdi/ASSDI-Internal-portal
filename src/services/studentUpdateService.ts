// ============================================================
// studentUpdateService — student profile correction requests
// ============================================================

export interface StudentUpdateRequest {
    id: string;
    studentUid: string;
    studentName: string;
    studentBatchName: string;
    studentRoll: string;
    /** { field: proposed value } — see STUDENT_EDITABLE_FIELDS */
    proposedChanges: Record<string, string>;
    /** { field: value at the time of the request } */
    currentData: Record<string, unknown>;
    status: "pending" | "approved" | "rejected";
    submittedAt: string | Date;
    reviewedAt?: string | Date;
    reviewedBy?: string;
    adminNote?: string;
}

export interface BulkReviewResult {
    done: number;
    failed: number;
    results: { id: string; ok: boolean; error?: string }[];
}

async function errorOf(res: Response, fallback: string): Promise<Error> {
    const data = await res.json().catch(() => null);
    return new Error(data?.error || fallback);
}

/** Student: send (or add to) a correction request. Only changed fields are kept. */
export const submitUpdateRequest = async (proposedChanges: Record<string, string>): Promise<void> => {
    const res = await fetch("/api/student/update-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposedChanges }),
    });
    if (!res.ok) throw await errorOf(res, "Failed to submit update request.");
};

/** Student: their own requests, newest first. */
export const getMyUpdateRequests = async (): Promise<StudentUpdateRequest[]> => {
    const res = await fetch("/api/student/update-request", { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

/** Student: the name on record is already correct and in English. */
export const confirmMyName = async (): Promise<void> => {
    const res = await fetch("/api/student/name-confirm", { method: "POST" });
    if (!res.ok) throw await errorOf(res, "Could not confirm the name.");
};

/** Admin: every request in the course. */
export const getAllUpdateRequests = async (): Promise<StudentUpdateRequest[]> => {
    const res = await fetch("/api/student/update-request", { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

async function review(requestIds: string[], action: "approve" | "reject", adminNote?: string): Promise<BulkReviewResult> {
    const res = await fetch("/api/student/update-request", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestIds, action, adminNote }),
    });
    if (!res.ok) throw await errorOf(res, `Failed to ${action} request.`);
    return res.json();
}

/** Admin: approve one or many requests; each applies independently. */
export const approveUpdateRequests = (requestIds: string[]) => review(requestIds, "approve");

/** Admin: reject one or many requests with an optional note for the student. */
export const rejectUpdateRequests = (requestIds: string[], adminNote: string) => review(requestIds, "reject", adminNote);
