import { describe, expect, it } from "vitest";
import {
    ATTENDANCE_STATUSES,
    CORRECTION_APPROVAL_OPTIONS,
    DEFAULT_CORRECTION_APPROVAL_STATUS,
    effectiveCorrectionStatus,
} from "./attendance";

describe("attendance correction approval status", () => {
    it("defaults to Late and lists it first", () => {
        expect(DEFAULT_CORRECTION_APPROVAL_STATUS).toBe("LATE");
        expect(CORRECTION_APPROVAL_OPTIONS[0]).toBe("LATE");
    });

    it("offers every attendance status exactly once", () => {
        expect([...CORRECTION_APPROVAL_OPTIONS].sort()).toEqual([...ATTENDANCE_STATUSES].sort());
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
