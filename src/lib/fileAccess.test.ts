import { describe, it, expect } from "vitest";
import { normalizeStoredPath, isPublicStoredPath, authorizeFileRead, authorizeFileDelete } from "./fileAccess";

describe("incubation evidence access", () => {
    it("requires the attachment-aware route for reads and deletes, even for an administrator", async () => {
        const admin = { id: "admin", email: "admin@test.local", displayName: "Administrator", role: "admin", courseId: "course" };
        for (const storedPath of ["incubation/course/program/private.png", "uploads/incubation/course/program/private.png"]) {
            for (const actor of [null, admin]) {
                await expect(authorizeFileRead(storedPath, actor)).resolves.toMatchObject({ allowed: false, status: 403 });
                await expect(authorizeFileDelete(storedPath, actor)).resolves.toMatchObject({ allowed: false, status: 403 });
            }
        }
    });
});

describe("feedback attachments", () => {
    it("are never served or deleted by raw path, not even for staff", async () => {
        const admin = { id: "admin", email: "admin@test.local", displayName: "Administrator", role: "admin", courseId: "course" };
        for (const storedPath of ["feedback/course/a.png", "uploads/feedback/course/a.png"]) {
            await expect(authorizeFileRead(storedPath, admin)).resolves.toMatchObject({ allowed: false, status: 403 });
            await expect(authorizeFileDelete(storedPath, admin)).resolves.toMatchObject({ allowed: false, status: 403 });
        }
    });
});

describe("normalizeStoredPath", () => {
    it("canonicalises the prefixes the various upload routes have written", () => {
        expect(normalizeStoredPath("uploads/homework/u1/a.pdf")).toBe("homework/u1/a.pdf");
        expect(normalizeStoredPath("/uploads/homework/u1/a.pdf")).toBe("homework/u1/a.pdf");
        expect(normalizeStoredPath("api/uploads/homework/u1/a.pdf")).toBe("homework/u1/a.pdf");
        expect(normalizeStoredPath("storage/private/homework/u1/a.pdf")).toBe("homework/u1/a.pdf");
        expect(normalizeStoredPath("homework/u1/a.pdf")).toBe("homework/u1/a.pdf");
    });

    it("collapses traversal instead of letting it reach an ownership check", () => {
        // The bug this guards: the old routes tested startsWith("homework/")
        // on the raw string, so a path that only *became* a homework path
        // after resolution skipped the owner check entirely.
        expect(normalizeStoredPath("resources/../homework/victim/a.pdf")).toBe(
            "homework/victim/a.pdf"
        );
        expect(normalizeStoredPath("a/b/../../homework/victim/a.pdf")).toBe(
            "homework/victim/a.pdf"
        );
    });

    it("rejects anything that escapes the storage root", () => {
        expect(normalizeStoredPath("../../etc/passwd")).toBeNull();
        expect(normalizeStoredPath("uploads/../../etc/passwd")).toBeNull();
        expect(normalizeStoredPath("..")).toBeNull();
    });

    it("normalises backslashes so Windows-style traversal is caught too", () => {
        expect(normalizeStoredPath("resources\\..\\homework\\victim\\a.pdf")).toBe(
            "homework/victim/a.pdf"
        );
        expect(normalizeStoredPath("..\\..\\etc\\passwd")).toBeNull();
    });

    it("rejects empty, root and NUL-bearing paths", () => {
        expect(normalizeStoredPath("")).toBeNull();
        expect(normalizeStoredPath("/")).toBeNull();
        expect(normalizeStoredPath(".")).toBeNull();
        // A NUL byte truncates the path at the filesystem layer.
        expect(normalizeStoredPath("images/logo.png\0.txt")).toBeNull();
    });

    it("drops query and fragment suffixes", () => {
        expect(normalizeStoredPath("images/logo.png?v=2")).toBe("images/logo.png");
        expect(normalizeStoredPath("images/logo.png#top")).toBe("images/logo.png");
    });
});

describe("isPublicStoredPath", () => {
    it("treats branding and CV template art as public", () => {
        expect(isPublicStoredPath("images/instructors/a.jpg")).toBe(true);
        expect(isPublicStoredPath("cv-templates/thumb.png")).toBe(true);
        expect(isPublicStoredPath("uploads/cv-templates/thumb.png")).toBe(true);
    });

    it("never treats student work as public", () => {
        expect(isPublicStoredPath("homework/u1/a.pdf")).toBe(false);
        expect(isPublicStoredPath("uploads/resources/notes.pdf")).toBe(false);
        expect(isPublicStoredPath("documents/routines/week.png")).toBe(false);
    });

    it("is not fooled by a public prefix appearing mid-path", () => {
        expect(isPublicStoredPath("homework/u1/images/secret.png")).toBe(false);
    });
});

describe("student profile photos", () => {
    const photo = "student-photos/course/student-1/a.jpg";
    const actor = (id: string, role: string, courseId = "course") => ({ id, role, courseId, email: "x@test.local", displayName: "X" });

    it("are readable by the student and the staff of their course only", async () => {
        await expect(authorizeFileRead(photo, null)).resolves.toMatchObject({ allowed: false, status: 401 });
        for (const ok of [actor("student-1", "student"), actor("t", "teacher"), actor("a", "admin")]) {
            await expect(authorizeFileRead(photo, ok)).resolves.toMatchObject({ allowed: true, isPublic: false });
        }
        for (const no of [actor("student-2", "student"), actor("t", "teacher", "other"), actor("a", "admin", "other")]) {
            await expect(authorizeFileRead(photo, no)).resolves.toMatchObject({ allowed: false, status: 403 });
            await expect(authorizeFileDelete(photo, no)).resolves.toMatchObject({ allowed: false, status: 403 });
        }
    });
});
