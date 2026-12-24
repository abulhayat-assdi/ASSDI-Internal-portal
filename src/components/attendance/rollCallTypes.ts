import type { AttendanceSessionKind, AttendanceStatus } from "@prisma/client";
import type { StatusCounts } from "@/lib/attendanceSession";

export interface RollCallStudent {
    id: string;
    roll: string;
    name: string;
    courseStatus?: string | null;
    photo?: string | null;
}

export interface RollCallTeacher {
    id: string;
    displayName: string;
    role: string;
}

export interface RollCallRecord {
    studentId: string;
    roll: string;
    studentName: string;
    status: AttendanceStatus;
    note: string;
}

/** One session as GET/POST/PUT /api/attendance/sessions return it. */
export interface RollCallSession {
    id: string;
    batchName: string;
    date: string;
    kind: AttendanceSessionKind;
    subject: string;
    note: string;
    takenAt: string;
    takenByName: string;
    updatedAt: string;
    records: RollCallRecord[];
    counts: StatusCounts;
}

export const STATUS_ORDER: AttendanceStatus[] = ["PRESENT", "ABSENT", "LATE", "EXCUSED", "FIELD"];

/** Short labels for the count pills on a session card. */
export const STATUS_SHORT: Record<AttendanceStatus, string> = {
    PRESENT: "P",
    ABSENT: "A",
    LATE: "L",
    EXCUSED: "Leave",
    FIELD: "Field",
};

export const STATUS_STYLE: Record<AttendanceStatus, { on: string; off: string; pill: string }> = {
    PRESENT: {
        on: "bg-emerald-600 text-white",
        off: "text-emerald-700 hover:bg-emerald-50",
        pill: "bg-emerald-50 text-emerald-700",
    },
    ABSENT: { on: "bg-red-600 text-white", off: "text-red-700 hover:bg-red-50", pill: "bg-red-50 text-red-700" },
    LATE: { on: "bg-amber-500 text-white", off: "text-amber-700 hover:bg-amber-50", pill: "bg-amber-50 text-amber-700" },
    EXCUSED: {
        on: "bg-slate-600 text-white",
        off: "text-slate-600 hover:bg-slate-100",
        pill: "bg-slate-100 text-slate-600",
    },
    FIELD: { on: "bg-sky-600 text-white", off: "text-sky-700 hover:bg-sky-50", pill: "bg-sky-50 text-sky-700" },
};

export const KIND_STYLE: Record<AttendanceSessionKind, string> = {
    CLASS: "bg-emerald-100 text-emerald-800",
    PRACTICE: "bg-violet-100 text-violet-800",
};
