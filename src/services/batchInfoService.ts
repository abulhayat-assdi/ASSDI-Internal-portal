// ============================================================
// batchInfoService — All Firestore calls replaced with API calls
// ============================================================

import type { BatchDateRecord, BatchDates } from "@/lib/batchDates";
import type { BatchOption } from "@/lib/batchOptions";

export interface BatchStudent {
    id?: string;
    batchName: string;
    roll: string;
    name: string;
    phone?: string;
    address?: string;
    dob?: string;
    educationalDegree?: string;
    category?: string;
    bloodGroup?: string;
    courseStatus?: "Running" | "Completed" | "Incomplete" | "Expelled";
    currentlyDoing?: string;
    companyName?: string;
    designation?: string;
    businessName?: string;
    businessType?: string;
    salary?: number;
    photo?: string;
    batchType?: "Running" | "Completed";
    isPublic?: boolean;
    completedAt?: string;
    createdAt?: string | Date;
    /** When the student's English name was confirmed; null = still to ask. */
    nameConfirmedAt?: string | Date | null;
    // Extended profile fields (from student form)
    email?: string;
    nidBirthNo?: string;
    fatherName?: string;
    motherName?: string;
    permanentAddress?: string;
    guardianName?: string;
    guardianPhone?: string;
    guardianEmail?: string;
    lastInstitute?: string;
    latestDegree?: string;
    gpaResult?: string;
    currentDistrict?: string;
    homeDistrict?: string;
    tShirtSize?: string;
    courseGoal?: string;
}

// ─── Backward-compat aliases ─────────────────────────────────
export type StudentBatchInfo = BatchStudent;


export interface BatchInfo {
    batchName: string;
    students: BatchStudent[];
    totalStudents: number;
    activeStudents?: number;
    completedStudents?: number;
}

export const getBatchStudents = async (batchName: string): Promise<BatchStudent[]> => {
    const res = await fetch(`/api/batch-info?batchName=${encodeURIComponent(batchName)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getAllBatchStudents = async (): Promise<BatchStudent[]> => {
    const res = await fetch("/api/batch-info?all=true", { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getPublicBatchStudents = async (batchName: string): Promise<BatchStudent[]> => {
    const res = await fetch(`/api/batch-info?batchName=${encodeURIComponent(batchName)}&public=true`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const addBatchStudent = async (student: Omit<BatchStudent, "id">): Promise<string> => {
    const res = await fetch("/api/batch-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(student),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to add student.");
    return data.id;
};

export const updateBatchStudent = async (id: string, data: Partial<BatchStudent>): Promise<void> => {
    const res = await fetch("/api/batch-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...data }),
    });
    if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to update student.");
    }
};

export const deleteBatchStudent = async (id: string): Promise<void> => {
    const res = await fetch(`/api/batch-info?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to delete student.");
};

export const importBatchStudents = async (students: Omit<BatchStudent, "id">[]): Promise<{ added: number; skipped: number }> => {
    const res = await fetch("/api/batch-info/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ students }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to import students.");
    return data;
};

export const findStudentByRoll = async (batchName: string, roll: string): Promise<BatchStudent | null> => {
    const res = await fetch(`/api/batch-info?batchName=${encodeURIComponent(batchName)}&roll=${encodeURIComponent(roll)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return data || null;
};

// ─── Backward-compat aliases ─────────────────────────────────

/** Like getAllBatchInfo, but throws when loading fails, so a failure is never shown as "no students". */
export async function loadAllBatchInfo(): Promise<BatchStudent[]> {
    const res = await fetch("/api/batch-info?all=true", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load students.");
    return res.json();
}

/** Alias for getAllBatchStudents */
export const getAllBatchInfo = getAllBatchStudents;

export async function getBatchDates(): Promise<BatchDateRecord[]> {
    const res = await fetch("/api/batch-info/dates", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load batch dates.");
    return res.json();
}

export async function updateBatchDates(batchName: string, dates: BatchDates): Promise<BatchDateRecord> {
    const res = await fetch("/api/batch-info/dates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchName, ...dates }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not save batch dates.");
    return data;
}

/** Save/upsert an entire batch (bulk) */
export const saveBatchInfo = async (
    batchName: string,
    students: BatchStudent[],
    batchType: "Running" | "Completed",
    completedAt?: Date | string,
    /** true when adding a new batch: refused if a batch with this name already has students */
    isNew = false
): Promise<void> => {
    const res = await fetch("/api/batch-info/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchName, students, batchType, completedAt, isNew }),
    }).catch(() => {
        throw new Error("সার্ভারের সাথে সংযোগ কেটে গেছে। ব্যাচটি সেভ হয়ে গিয়ে থাকতে পারে — পেজ রিফ্রেশ করে দেখে নিন, না থাকলে আবার সেভ করুন।");
    });
    if (!res.ok) {
        // A proxy error page is HTML, not JSON.
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || `সার্ভার এই মুহূর্তে সাড়া দিচ্ছে না (${res.status})। একটু পরে আবার চেষ্টা করুন।`);
    }
};

export const updateStudentPhoto = async (batchName: string, roll: string, photo: string | null): Promise<void> => {
    const res = await fetch("/api/batch-info/photo", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchName, roll, photo }),
    });
    if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to update photo.");
    }
};

/** Delete an entire batch and all its students (admin only) */
export const deleteBatch = async (batchName: string): Promise<void> => {
    const res = await fetch(
        `/api/batch-info/delete-batch?batchName=${encodeURIComponent(batchName)}`,
        { method: "DELETE" }
    );
    if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete batch.");
    }
};

/** Return unique batch names from all students */
/** Every batch of the course with its status (see lib/batchOptions). */
export async function getBatchOptions(): Promise<BatchOption[]> {
    const res = await fetch("/api/schedule/batches?all=1", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load batches.");
    return res.json();
}

