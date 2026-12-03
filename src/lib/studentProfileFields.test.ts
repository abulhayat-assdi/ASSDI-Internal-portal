import { describe, it, expect } from "vitest";
import {
    isEnglishName,
    tidyName,
    normalizePhone,
    coerceStudentChanges,
    validateStudentChanges,
    isStudentEditableField,
    currentFieldValue,
} from "./studentProfileFields";

describe("isEnglishName", () => {
    it.each(["Md. Abdullah Al-Mamun", "Sharmin Akter", "O'Neil Rahman", "  Rafiq   Islam "])("accepts %s", (n) => {
        expect(isEnglishName(n)).toBe(true);
    });
    it.each(["মোঃ আব্দুল্লাহ", "Md. আব্দুল্লাহ", "A", "", "Rahim123", ". -"])("rejects %s", (n) => {
        expect(isEnglishName(n)).toBe(false);
    });
    it("tidies spacing", () => {
        expect(tidyName("  Rafiq   Islam ")).toBe("Rafiq Islam");
    });
});

describe("field whitelist", () => {
    it("never lets a student change roll or batch", () => {
        expect(isStudentEditableField("roll")).toBe(false);
        expect(isStudentEditableField("batchName")).toBe(false);
        expect(isStudentEditableField("name")).toBe(true);
        expect(coerceStudentChanges({ roll: "99", batchName: "X", name: "Ali Khan" })).toEqual({ name: "Ali Khan" });
    });
});

describe("normalizePhone", () => {
    it("normalises BD mobiles", () => {
        expect(normalizePhone("1712-345678")).toBe("01712345678");
        expect(normalizePhone("01712 345678")).toBe("01712345678");
        expect(normalizePhone("+880 1712-345678")).toBe("+8801712345678");
        expect(normalizePhone("")).toBe("");
    });
});

describe("coerceStudentChanges", () => {
    it("coerces to column types and drops invalid enums", () => {
        expect(
            coerceStudentChanges({
                salary: "৳ 25,000",
                category: "Other",
                courseStatus: "Done",
                currentlyDoing: "Studying Further",
                guardianEmail: "NotAnEmail",
                email: "A@B.COM",
                dob: "",
            })
        ).toEqual({ salary: 25000, currentlyDoing: "StudyingFurther", email: "a@b.com", dob: null });
    });
});

describe("validateStudentChanges", () => {
    it("requires an English name and sane formats", () => {
        expect(validateStudentChanges({ name: "Ali Khan", phone: "01712345678", dob: "2001-05-12" })).toEqual([]);
        expect(validateStudentChanges({ name: "আলী" })).toHaveLength(1);
        expect(validateStudentChanges({ phone: "123" })).toHaveLength(1);
        expect(validateStudentChanges({ phone: "" })).toHaveLength(1);
        expect(validateStudentChanges({ email: "x@" })).toHaveLength(1);
        expect(validateStudentChanges({ dob: "12/05/2001" })).toHaveLength(1);
        expect(validateStudentChanges({ bloodGroup: "Z+" })).toHaveLength(1);
    });
});

describe("currentFieldValue", () => {
    it("reads stored values as form strings", () => {
        expect(currentFieldValue({ salary: 0 }, "salary")).toBe("");
        expect(currentFieldValue({ salary: 1200 }, "salary")).toBe("1200");
        expect(currentFieldValue({ currentlyDoing: "Nothing" }, "currentlyDoing")).toBe("StudyingFurther");
        expect(currentFieldValue({ email: null }, "email")).toBe("");
    });
});
