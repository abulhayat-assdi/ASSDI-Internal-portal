import { describe, expect, it } from "vitest";
import type { JWTPayload } from "@/lib/auth";
import { canEditQuiz, canManageAllQuizzes } from "./access";

const base = { email: "x@example.com", displayName: "X", courseId: "c1" };
const teacher: JWTPayload = { ...base, id: "t1", role: "teacher", permissions: ["quiz"] };
const otherTeacher: JWTPayload = { ...base, id: "t2", role: "teacher", permissions: ["quiz"] };
const quizManagerTeacher: JWTPayload = { ...base, id: "t3", role: "teacher", permissions: ["quiz", "admin_quiz"] };
const admin: JWTPayload = { ...base, id: "a1", role: "admin", permissions: ["admin_panel"] };

const quiz = { createdByUid: "t1" };

describe("quiz access", () => {
    it("lets the creator edit their own quiz", () => {
        expect(canEditQuiz(teacher, quiz)).toBe(true);
    });

    it("keeps another plain teacher read-only", () => {
        expect(canManageAllQuizzes(otherTeacher)).toBe(false);
        expect(canEditQuiz(otherTeacher, quiz)).toBe(false);
    });

    it("lets a teacher with Manage Quiz access edit any quiz", () => {
        expect(canEditQuiz(quizManagerTeacher, quiz)).toBe(true);
    });

    it("lets admins edit any quiz", () => {
        expect(canEditQuiz(admin, quiz)).toBe(true);
    });
});
