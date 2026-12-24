/**
 * studentService — Student-related API calls
 */

export interface BatchStudent {
    id: string;
    batchId: string;
    batchName: string;
    roll: string;
    name: string;
    phone: string;
    address: string;
    educationalDegree?: string;
    courseStatus: string;
    currentlyDoing?: string;
    companyName?: string;
    designation?: string;
    businessName?: string;
    businessType?: string;
    salary: number;
    /** When the student's English name was confirmed; null = still to ask. */
    nameConfirmedAt?: string | null;
}

export const getStudentProfile = async (): Promise<BatchStudent | null> => {
    try {
        const res = await fetch("/api/student/profile", { cache: "no-store" });
        if (!res.ok) return null;
        return res.json();
    } catch {
        return null;
    }
};
