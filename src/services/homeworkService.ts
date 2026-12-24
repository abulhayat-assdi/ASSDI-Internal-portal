// ============================================================
// homeworkService — All Firebase calls replaced with API calls
// ============================================================

import { uploadForm, errorMessage, UploadNetworkError } from "@/lib/uploads/client";

export interface HomeworkFile {
    url: string;
    storagePath: string;
    fileName: string;
    size?: number;
}

export type UploadedFile = HomeworkFile;


export interface HomeworkSubmission {
    id: string;
    studentUid: string;
    studentName: string;
    studentRoll: string;
    studentBatchName: string;
    teacherName: string;
    subject: string;
    files?: HomeworkFile[];
    fileUrl?: string;
    storagePath?: string;
    fileName?: string;
    textContent?: string;
    submissionDate: string;
    assignmentId?: string;
    submittedAt: string;
    // Grading (students get these only after the work is returned)
    marks?: number | null;
    feedback?: string | null;
    gradedAt?: string | null;
    gradedByName?: string | null;
    returnedAt?: string | null;
    // Student view only: the folder's marking setup and thread size
    marksEnabled?: boolean;
    totalMarks?: number | null;
    commentCount?: number;
}

export interface HomeworkComment {
    id: string;
    authorUid: string;
    authorName: string;
    authorRole: string;
    body: string;
    createdAt: string;
}

export interface HomeworkAssignment {
    id: string;
    teacherUid: string;
    teacherName: string;
    title: string;
    deadlineDate: string;
    /** Optional "HH:mm" cut-off on deadlineDate (Asia/Dhaka); null/absent = end of day. */
    deadlineTime?: string | null;
    batchName: string;
    /** when true, submissions are marked out of totalMarks */
    marksEnabled?: boolean;
    totalMarks?: number | null;
    createdAt: string;
    /** true when this folder is shared with the viewer (not owned by them) */
    isSharedWithMe?: boolean;
    /** number of teachers this folder is shared with (owner view) */
    sharedCount?: number;
    sharedWith?: HomeworkAssignmentShare[];
}

export interface HomeworkAssignmentShare {
    id: string;
    assignmentId: string;
    sharedWithTeacherUid: string;
    sharedWithTeacherName: string;
    sharedByUid: string;
    createdAt: string;
}

export interface ShareableTeacher {
    teacherUid: string;
    teacherName: string;
    designation?: string;
    profileImageUrl?: string | null;
}

// ─── Assignments ───────────────────────────────────────────

export const getAssignmentsByTeacher = async (teacherUid: string): Promise<HomeworkAssignment[]> => {
    const res = await fetch(`/api/homework/assignments?teacherUid=${encodeURIComponent(teacherUid)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getAssignmentsByBatch = async (batchName: string): Promise<HomeworkAssignment[]> => {
    const res = await fetch(`/api/homework/assignments?batchName=${encodeURIComponent(batchName)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const addAssignment = async (assignment: Omit<HomeworkAssignment, "id" | "createdAt">): Promise<string> => {
    const res = await fetch("/api/homework/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assignment),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to add assignment.");
    return data.id;
};

export const deleteAssignment = async (id: string): Promise<void> => {
    const res = await fetch(`/api/homework/assignments?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to delete assignment.");
};

// ─── Sharing (view-only, owner-managed) ───────────────────────

export const getAssignmentShares = async (assignmentId: string): Promise<HomeworkAssignmentShare[]> => {
    const res = await fetch(`/api/homework/assignments/share?assignmentId=${encodeURIComponent(assignmentId)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const shareAssignment = async (assignmentId: string, teachers: { uid: string; name: string }[]): Promise<HomeworkAssignmentShare[]> => {
    const res = await fetch("/api/homework/assignments/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId, teachers }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to share assignment.");
    return data;
};

export const unshareAssignment = async (assignmentId: string, teacherUid: string): Promise<void> => {
    const res = await fetch(
        `/api/homework/assignments/share?assignmentId=${encodeURIComponent(assignmentId)}&teacherUid=${encodeURIComponent(teacherUid)}`,
        { method: "DELETE" }
    );
    if (!res.ok) throw new Error("Failed to remove share.");
};

/** Teachers in this course who can be shared with (excludesUid = the owner) */
export const getShareableTeachers = async (excludeUid?: string): Promise<ShareableTeacher[]> => {
    const res = await fetch("/api/resources/teachers", { cache: "no-store" });
    if (!res.ok) return [];
    const data: ShareableTeacher[] = await res.json();
    return excludeUid ? data.filter((t) => t.teacherUid !== excludeUid) : data;
};

export const getSubmissionsByAssignment = async (assignmentId: string): Promise<HomeworkSubmission[]> => {
    const res = await fetch(`/api/homework?assignmentId=${encodeURIComponent(assignmentId)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

// ─── Submissions ───────────────────────────────────────────

export const getSubmissionsByTeacher = async (teacherName: string): Promise<HomeworkSubmission[]> => {
    const res = await fetch(`/api/homework?teacherName=${encodeURIComponent(teacherName)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getSubmissionsByStudent = async (studentUid: string): Promise<HomeworkSubmission[]> => {
    const res = await fetch(`/api/homework?studentUid=${encodeURIComponent(studentUid)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getSubmissionsByBatch = async (batchName: string): Promise<HomeworkSubmission[]> => {
    const res = await fetch(`/api/homework?batchName=${encodeURIComponent(batchName)}`, { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

export const getAllSubmissions = async (): Promise<HomeworkSubmission[]> => {
    const res = await fetch("/api/homework?all=true", { cache: "no-store" });
    if (!res.ok) return [];
    return res.json();
};

/** Retried when the connection drops: the server recognises a repeat and returns the first submission. */
export const submitHomework = async (data: Omit<HomeworkSubmission, "id" | "submittedAt">): Promise<string> => {
    const body = JSON.stringify(data);
    for (let attempt = 1; ; attempt++) {
        const res = await fetch("/api/homework", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
        }).catch(() => null);
        if (res?.ok) return (await res.json()).id;
        if (res && ![502, 503, 504].includes(res.status)) {
            throw new HomeworkApiError(await errorMessage(res, "Failed to submit homework."), undefined, res.status);
        }
        if (attempt >= 4) throw new UploadNetworkError();
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
};

export const deleteSubmission = async (id: string, filePaths: string[]): Promise<void> => {
    const res = await fetch("/api/homework", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, filePaths }),
    });
    if (!res.ok) throw new Error("Failed to delete submission.");
};

// ─── File Upload ────────────────────────────────────────────

/** Files already on the server, so submitting again after a failure doesn't send them twice. */
const uploadedFiles = new WeakMap<File, HomeworkFile>();

/** Upload one homework file. Large files go in pieces and survive a dropped connection. */
export const uploadHomeworkFile = async (
    file: File,
    onProgress?: (fraction: number) => void,
    onReconnecting?: (waiting: boolean) => void
): Promise<HomeworkFile> => {
    const done = uploadedFiles.get(file);
    if (done) return done;

    const form = new FormData();
    form.append("file", file);
    form.append("category", "homework");
    const res = await uploadForm("/api/storage/upload", form, { onProgress, onReconnecting, retryFinal: true });
    if (!res.ok) {
        throw new HomeworkApiError(`${file.name}: ${await errorMessage(res, "Upload failed")}`, undefined, res.status);
    }
    const data = await res.json();
    const uploaded = { url: data.fileUrl, storagePath: data.storagePath, fileName: file.name, size: file.size };
    uploadedFiles.set(file, uploaded);
    return uploaded;
};

// ─── Backward-compat aliases ─────────────────────────────────

/** Alias for getAllSubmissions */
export const getAllHomework = getAllSubmissions;

/** Alias for deleteSubmission */
export const deleteHomework = deleteSubmission;

/** Admin cleanup function — removes submissions for completed batches */
export const cleanupCompletedBatchHomework = async (batches: string | { batchName: string; completedAt: Date }[]): Promise<{ deleted: number }> => {
    const payload = typeof batches === 'string' 
        ? { batches: [{ batchName: batches, completedAt: new Date() }] }
        : { batches };

    const res = await fetch("/api/homework/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to cleanup homework.");
    return { deleted: data.deleted || 0 };
};

/** Get homework assignments for a teacher */
export const getHomeworkAssignmentsByTeacher = getAssignmentsByTeacher;

/** Get submissions by teacher name */
export const getHomeworkByTeacher = getSubmissionsByTeacher;

/** Get active assignments for a student by batch */
export const getActiveHomeworkAssignmentsForStudent = getAssignmentsByBatch;

/** Get submissions by student UID */
export const getHomeworkByStudent = getSubmissionsByStudent;

/** Create a new assignment (alias) */
export const createHomeworkAssignment = addAssignment;

/** Delete an assignment (alias) */
export const deleteHomeworkAssignment = deleteAssignment;

/** Update an assignment */
export class HomeworkApiError extends Error {
    constructor(message: string, public data?: Record<string, unknown>, public status?: number) {
        super(message);
    }
}

export const updateHomeworkAssignment = async (id: string, data: Partial<Omit<HomeworkAssignment, "id" | "createdAt">>): Promise<void> => {
    const res = await fetch("/api/homework/assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...data }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new HomeworkApiError(body.error || "Failed to update assignment.", body);
    }
};

// ─── Grading, comments, file viewer ───────────────────────────

async function jsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new HomeworkApiError(body.error || fallback, body);
    return body as T;
}

export const gradeSubmission = async (
    submissionId: string,
    data: { marks?: number | string | null; feedback?: string; action?: "save" | "return" | "unreturn" }
): Promise<HomeworkSubmission> => {
    const res = await fetch("/api/homework/grade", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId, ...data }),
    });
    return jsonOrThrow(res, "Failed to save the grade.");
};

export const returnAllGraded = async (assignmentId: string): Promise<{ returned: number; ids: string[]; returnedAt: string | null }> => {
    const res = await fetch("/api/homework/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId, action: "return_all" }),
    });
    return jsonOrThrow(res, "Failed to return submissions.");
};

export const getHomeworkComments = async (submissionId: string): Promise<{ comments: HomeworkComment[]; canPost: boolean }> => {
    const res = await fetch(`/api/homework/comments?submissionId=${encodeURIComponent(submissionId)}`, { cache: "no-store" });
    return jsonOrThrow(res, "Failed to load comments.");
};

export const postHomeworkComment = async (submissionId: string, body: string): Promise<HomeworkComment> => {
    const res = await fetch("/api/homework/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId, body }),
    });
    return jsonOrThrow(res, "Failed to post the comment.");
};

/** A 60-minute public link to one file, for the Microsoft Office viewer. */
export const getHomeworkFileViewLink = async (submissionId: string, fileIndex: number): Promise<{ url: string; expiresAt: string }> => {
    const res = await fetch("/api/homework/file-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId, fileIndex }),
    });
    return jsonOrThrow(res, "Could not prepare the file for viewing.");
};

/** Upload multiple homework files one after another; progress is 0–100 over all of them. */
export const uploadMultipleHomeworkFiles = async (
    files: File[],
    onProgress?: (percent: number) => void,
    onReconnecting?: (waiting: boolean) => void
): Promise<HomeworkFile[]> => {
    const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
    const results: HomeworkFile[] = [];
    let before = 0;
    for (const file of files) {
        const report = (fraction: number) => onProgress?.(Math.round(((before + fraction * file.size) / total) * 100));
        results.push(await uploadHomeworkFile(file, report, onReconnecting));
        before += file.size;
        report(0);
    }
    return results;
};

/** Format a homework date string to local display format */
export const formatHomeworkDate = (date: string | Date): string => {
    if (!date) return "";
    try {
        const d = typeof date === "string" ? new Date(date) : date;
        return d.toLocaleDateString("en-BD", {
            year: "numeric", month: "short", day: "numeric"
        });
    } catch {
        return typeof date === "string" ? date : "";
    }
};


