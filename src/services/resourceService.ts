// ============================================================
// resourceService — All Firebase calls replaced with API calls
// ============================================================

import { uploadForm, errorMessage } from "@/lib/uploads/client";

export interface Resource {
    id: string;
    title: string;
    category: "Course Module" | "Class Routine" | "Notes" | "Assignment" | "Exam / Practice";
    uploadedByUid: string;
    uploadedByName: string;
    uploadDate: string;
    createdAt?: string;
    description?: string;
    teacherName?: string;
    order?: number;
    fileUrl: string;
    storagePath?: string;
    fileName?: string;
}

/**
 * Upload a resource file via the storage API.
 * Session cookie is sent automatically — no Firebase ID token needed.
 */
export const uploadResourceFile = async (
    file: File,
    category: string,
    onProgress?: (progress: number) => void
): Promise<{ fileUrl: string; storagePath: string; fileName: string }> => {
    const form = new FormData();
    form.append("file", file);
    form.append("category", "resource");
    form.append("path", category.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 40));

    const res = await uploadForm("/api/storage/upload", form, {
        onProgress: (f) => onProgress?.(Math.round(f * 100)),
        retryFinal: true,
    });
    if (!res.ok) throw new Error(await errorMessage(res, "Upload failed"));
    const { fileUrl, storagePath, fileName } = await res.json();
    return { fileUrl, storagePath, fileName };
};

export const deleteResourceFile = async (storagePath: string): Promise<void> => {
    try {
        await fetch(`/api/storage/delete?path=${encodeURIComponent(storagePath)}`, { method: "DELETE" });
    } catch (err) {
        console.warn("Storage file deletion failed:", err);
    }
};

export const getAllResources = async (): Promise<Resource[]> => {
    const res = await fetch("/api/resources", { cache: "no-store" });
    if (!res.ok) return [];
    const data: Resource[] = await res.json();
    return data.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
};

/** Fetch course modules and map them to the Resource interface for the Resource Library. */
export const getCourseModulesForLibrary = async (): Promise<Resource[]> => {
    const res = await fetch("/api/admin/course-modules", { cache: "no-store" });
    if (!res.ok) return [];
    const modules: Array<{
        id: string;
        title: string;
        description?: string;
        teacherName?: string;
        teacherEmail?: string;
        order?: number;
        isPublished?: boolean;
    }> = await res.json();
    return modules
        .filter(m => m.isPublished !== false)
        .map(m => ({
            id: m.id,
            title: m.title,
            category: "Course Module" as const,
            uploadedByUid: "",
            uploadedByName: m.teacherName || "",
            uploadDate: "",
            description: m.description,
            teacherName: m.teacherName || "",
            order: m.order,
            fileUrl: "",
        }));
};

export const addResource = async (resource: Omit<Resource, "id" | "uploadDate" | "createdAt">): Promise<string> => {
    const res = await fetch("/api/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(resource),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to add resource.");
    return data.id;
};

export const updateResource = async (id: string, data: Partial<Omit<Resource, "id" | "uploadDate" | "createdAt">>): Promise<void> => {
    const res = await fetch("/api/resources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...data }),
    });
    if (!res.ok) throw new Error("Failed to update resource.");
};

export const deleteResource = async (id: string): Promise<void> => {
    const res = await fetch(`/api/resources?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to delete resource.");
};
