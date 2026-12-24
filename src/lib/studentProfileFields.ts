// Which BatchStudent fields a student may ask to correct, how each one is
// validated, and how loosely-typed request JSON is coerced into column types.
// Pure (no DB) so the student API, the admin approval path and tests share it.
//
// Roll and batch are deliberately absent: they identify the student and only
// an admin changes them (from All Batch Info).

import { normalizeCurrentlyDoing } from "@/lib/currentlyDoing";

export const STUDENT_EDITABLE_FIELDS = [
    "name",
    "phone",
    "dob",
    "educationalDegree",
    "category",
    "bloodGroup",
    "address",
    "email",
    "nidBirthNo",
    "fatherName",
    "motherName",
    "permanentAddress",
    "guardianName",
    "guardianPhone",
    "guardianEmail",
    "lastInstitute",
    "latestDegree",
    "gpaResult",
    "currentDistrict",
    "homeDistrict",
    "tShirtSize",
    "courseGoal",
    "courseStatus",
    "currentlyDoing",
    "companyName",
    "designation",
    "businessName",
    "businessType",
    "salary",
] as const;

export type StudentEditableField = (typeof STUDENT_EDITABLE_FIELDS)[number];

const EDITABLE = new Set<string>(STUDENT_EDITABLE_FIELDS);

export function isStudentEditableField(key: string): key is StudentEditableField {
    return EDITABLE.has(key);
}

export const FIELD_LABELS: Record<StudentEditableField, string> = {
    name: "Name (English)",
    phone: "Phone",
    dob: "Date of Birth",
    educationalDegree: "Educational Degree",
    category: "Category",
    bloodGroup: "Blood Group",
    address: "Address",
    email: "Email",
    nidBirthNo: "NID / Birth Certificate No",
    fatherName: "Father's Name",
    motherName: "Mother's Name",
    permanentAddress: "Permanent Address",
    guardianName: "Guardian Name",
    guardianPhone: "Guardian Phone",
    guardianEmail: "Guardian Email",
    lastInstitute: "Last Institute",
    latestDegree: "Latest Degree",
    gpaResult: "GPA / Result",
    currentDistrict: "Current District",
    homeDistrict: "Home District",
    tShirtSize: "T-Shirt Size",
    courseGoal: "Course Goal",
    courseStatus: "Course Status",
    currentlyDoing: "Currently Doing",
    companyName: "Company Name",
    designation: "Designation",
    businessName: "Business Name",
    businessType: "Business Type",
    salary: "Salary / Income",
};

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const TSHIRT_SIZES = ["S", "M", "L", "XL", "XXL", "XXXL"] as const;
const COURSE_STATUSES = ["Running", "Completed", "Incomplete", "Expelled"] as const;

/** Collapse runs of whitespace and trim. */
export function tidyName(raw: unknown): string {
    return String(raw ?? "").replace(/\s+/g, " ").trim();
}

/**
 * A name written in English letters: at least two letters, made of A–Z,
 * spaces, dots, hyphens and apostrophes (e.g. "Md. Abdullah Al-Mamun").
 */
export function isEnglishName(raw: unknown): boolean {
    const name = tidyName(raw);
    if (name.length < 2 || name.length > 80) return false;
    if (!/^[A-Za-z][A-Za-z .'\-]*$/.test(name)) return false;
    return (name.match(/[A-Za-z]/g) || []).length >= 2;
}

/** Text a student or admin typed for a field, as the column stores it. */
function str(v: unknown): string {
    return String(v ?? "").trim();
}

/** Digits only, keeping a leading "+"; Excel-stripped BD mobiles get their 0 back. */
export function normalizePhone(raw: unknown): string {
    let s = String(raw ?? "").trim();
    if (!s) return "";
    const plus = s.startsWith("+");
    s = s.replace(/[^\d]/g, "");
    if (!plus && /^1[3-9]\d{8}$/.test(s)) s = "0" + s;
    return plus ? "+" + s : s;
}

/**
 * Coerces { field: value } JSON into BatchStudent column values. Unknown keys
 * are dropped; enum values that don't fit are dropped rather than failing the
 * whole update. Returns Prisma-ready data.
 */
export function coerceStudentChanges(raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!isStudentEditableField(key)) continue;
        switch (key) {
            case "name": {
                const n = tidyName(value);
                if (n) out.name = n;
                break;
            }
            case "phone":
                out.phone = normalizePhone(value);
                break;
            case "guardianPhone":
                out.guardianPhone = normalizePhone(value) || null;
                break;
            case "address":
            case "companyName":
            case "designation":
            case "businessName":
            case "businessType":
                out[key] = str(value);
                break;
            case "category": {
                const v = str(value);
                if (v === "Alim" || v === "General") out.category = v;
                else if (v === "") out.category = null;
                break;
            }
            case "courseStatus": {
                const v = str(value);
                if ((COURSE_STATUSES as readonly string[]).includes(v)) out.courseStatus = v;
                break;
            }
            case "currentlyDoing":
                out.currentlyDoing = normalizeCurrentlyDoing(str(value)) || null;
                break;
            case "salary": {
                const n = Number(String(value ?? "").replace(/[^\d.]/g, ""));
                out.salary = Number.isFinite(n) ? n : 0;
                break;
            }
            case "email":
            case "guardianEmail": {
                const e = str(value).toLowerCase();
                if (e && !e.includes("@")) break;
                out[key] = e || null;
                break;
            }
            default: {
                const v = str(value);
                out[key] = v || null;
            }
        }
    }
    return out;
}

/**
 * Validates a student's own correction request. Returns Bangla messages for
 * the first problem found per field (empty when everything is acceptable).
 */
export function validateStudentChanges(changes: Record<string, unknown>): string[] {
    const errors: string[] = [];
    const has = (k: string) => Object.prototype.hasOwnProperty.call(changes, k);
    const val = (k: string) => String(changes[k] ?? "").trim();

    if (has("name") && !isEnglishName(changes.name)) {
        errors.push("নাম ইংরেজি অক্ষরে লিখুন (যেমন: Md. Abdullah Al Mamun)।");
    }
    for (const k of ["phone", "guardianPhone"]) {
        if (has(k) && val(k)) {
            const digits = normalizePhone(val(k)).replace(/\D/g, "");
            if (digits.length < 10 || digits.length > 14) {
                errors.push(`${FIELD_LABELS[k as StudentEditableField]} সঠিক নয়।`);
            }
        }
    }
    if (has("phone") && !val("phone")) errors.push("ফোন নম্বর খালি রাখা যাবে না।");
    for (const k of ["email", "guardianEmail"]) {
        if (has(k) && val(k) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val(k))) {
            errors.push(`${FIELD_LABELS[k as StudentEditableField]} সঠিক নয়।`);
        }
    }
    if (has("dob") && val("dob") && !/^\d{4}-\d{2}-\d{2}$/.test(val("dob"))) {
        errors.push("জন্ম তারিখ সঠিক নয়।");
    }
    if (has("bloodGroup") && val("bloodGroup") && !(BLOOD_GROUPS as readonly string[]).includes(val("bloodGroup"))) {
        errors.push("ব্লাড গ্রুপ সঠিক নয়।");
    }
    if (has("tShirtSize") && val("tShirtSize") && !(TSHIRT_SIZES as readonly string[]).includes(val("tShirtSize"))) {
        errors.push("টি-শার্ট সাইজ সঠিক নয়।");
    }
    if (has("salary") && val("salary") && !Number.isFinite(Number(val("salary")))) {
        errors.push("বেতন / আয় সংখ্যায় লিখুন।");
    }
    return errors;
}

/** The value a BatchStudent row currently holds for a field, as a form string. */
export function currentFieldValue(student: Record<string, unknown>, key: StudentEditableField): string {
    const v = student[key];
    if (v == null) return "";
    if (key === "currentlyDoing") return normalizeCurrentlyDoing(v as string);
    if (key === "salary") return Number(v) ? String(v) : "";
    return String(v);
}
