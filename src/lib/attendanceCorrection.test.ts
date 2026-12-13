import { describe, expect, it } from "vitest";
import {
    ATTENDANCE_STATUSES,
    CORRECTION_APPROVAL_OPTIONS,
    correctionOptions,
    defaultApprovalStatus,
    effectiveCorrectionStatus,
} from "./attendance";

describe("attendance correction approval status", () => {
    it("pre-selects what the student asked for", () => {
        expect(defaultApprovalStatus({ requestedStatus: "LATE" })).toBe("LATE");
        expect(defaultApprovalStatus({ requestedStatus: "EXCUSED" })).toBe("EXCUSED");
        expect(defaultApprovalStatus({ requestedStatus: "ABSENT" })).toBe("ABSENT");
    });

    it("offers the reviewer every attendance status exactly once", () => {
        expect([...CORRECTION_APPROVAL_OPTIONS].sort()).toEqual([...ATTENDANCE_STATUSES].sort());
    });

    it("lets the student ask for any status but the one on record", () => {
        expect(correctionOptions("ABSENT")).toEqual(["LATE", "PRESENT", "EXCUSED"]);
        expect(correctionOptions("LATE")).toEqual(["PRESENT", "EXCUSED", "ABSENT"]);
    });

    it("never lets the student ask for FIELD; only a reviewer may set it", () => {
        expect(correctionOptions("FIELD")).toEqual(["LATE", "PRESENT", "EXCUSED", "ABSENT"]);
        expect(CORRECTION_APPROVAL_OPTIONS).toContain("FIELD");
    });

    it("keeps a FIELD approval as FIELD", () => {
        expect(
            effectiveCorrectionStatus({ status: "APPROVED", requestedStatus: "PRESENT", approvedStatus: "FIELD" })
        ).toBe("FIELD");
    });

    it("uses the reviewer's choice when one was made", () => {
        expect(
            effectiveCorrectionStatus({ status: "APPROVED", requestedStatus: "PRESENT", approvedStatus: "LATE" })
        ).toBe("LATE");
        expect(
            effectiveCorrectionStatus({ status: "APPROVED", requestedStatus: "PRESENT", approvedStatus: "ABSENT" })
        ).toBe("ABSENT");
    });

    it("falls back to the requested status for approvals made before the choice existed", () => {
        expect(
            effectiveCorrectionStatus({ status: "APPROVED", requestedStatus: "PRESENT", approvedStatus: null })
        ).toBe("PRESENT");
    });

    it("has no applied status unless approved", () => {
        expect(effectiveCorrectionStatus({ status: "PENDING", requestedStatus: "PRESENT" })).toBeNull();
        expect(
            effectiveCorrectionStatus({ status: "REJECTED", requestedStatus: "PRESENT", approvedStatus: null })
        ).toBeNull();
    });
});
