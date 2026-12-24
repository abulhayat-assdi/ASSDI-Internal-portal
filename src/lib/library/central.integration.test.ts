import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startIncubationTestDatabase } from "../../../test/incubation-database";
import type { JWTPayload } from "@/lib/auth";

vi.mock("@/lib/notifications", () => ({ notifyStudentOfLibraryUpdate: () => {} }));

type Lib = typeof import("./server");
let lib: Lib;
let fixture: Awaited<ReturnType<typeof startIncubationTestDatabase>>;
let prisma: (typeof import("@/lib/db"))["prisma"];

const migration = (name: string) => readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8");
const admin = { id: "a", role: "admin", displayName: "Admin", email: "a@t.local", courseId: "sales" } as JWTPayload;
const student = (courseId: string, roll: string) =>
    ({ id: `${courseId}-${roll}`, role: "student", courseId, displayName: `S${roll}`, email: "", studentBatchName: "B-01", studentRoll: roll }) as JWTPayload;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const ask = (s: JWTPayload, bookId: string) => lib.requestLoan(s, { bookId, startDate: today(), dueDate: today(), note: "" });
const centralBook = async (title: string) => (await lib.getStaffOverview(null)).books.find((b) => b.title === title)!;

beforeAll(async () => {
    fixture = await startIncubationTestDatabase(60000 + (process.pid % 3000));
    process.env.DATABASE_URL = fixture.url;

    // Rebuild the library as it was before the change, with books in it, then
    // run the real migration over that.
    await fixture.db.exec(
        "DROP TABLE library_extensions, library_loans, library_book_courses, library_books, library_settings CASCADE;" +
            migration("202611290001_book_library")
    );
    const book = (id: string, course: string, title: string, author: string | null, copies: number, extra = "NULL") =>
        `INSERT INTO library_books (id, course_id, title, author, total_copies, category, updated_at)
         VALUES ('${id}', '${course}', '${title}', ${author ? `'${author}'` : "NULL"}, ${copies}, ${extra}, now());`;
    const loan = (id: string, course: string, bookId: string, uid: string, status: string) =>
        `INSERT INTO library_loans (id, course_id, book_id, student_uid, student_name, student_roll, student_batch_name, start_date, due_date, status, updated_at)
         VALUES ('${id}', '${course}', '${bookId}', '${uid}', 'Old', '9', 'B-00', '2026-12-01', '2026-12-02', '${status}', now());`;
    await fixture.db.exec(
        ["sales:sales-marketing", "tele:telesales", "other:other"]
            .map((c) => c.split(":"))
            .map(([id, slug]) => `INSERT INTO courses (id, slug, name, settings, updated_at) VALUES ('${id}', '${slug}', '${id}', '{"features":{"library":true}}', now());`)
            .join("") +
            book("s1", "sales", "Shared Book", "Writer", 4) +
            book("t1", "tele", "shared  book", "WRITER", 4, "'Sales'") +
            book("s2", "sales", "No Author", null, 1) +
            book("t2", "tele", "No Author", null, 2) +
            book("t3", "tele", "Tele Only", null, 1) +
            book("o1", "other", "Shared Book", "Writer", 7) +
            loan("old", "tele", "t1", "gone", "RETURNED")
    );
    await fixture.db.exec(migration("202612240003_central_library"));

    prisma = (await import("@/lib/db")).prisma;
    lib = await import("./server");
    for (const courseId of ["sales", "tele"]) {
        const batch = await prisma.batch.create({ data: { courseId, name: "B-01" } });
        for (const roll of ["1", "2", "3"]) {
            await prisma.batchStudent.create({ data: { courseId, batchId: batch.id, batchName: "B-01", roll, name: `${courseId} ${roll}`, phone: "" } });
            await prisma.user.create({
                data: { id: `${courseId}-${roll}`, courseId, email: `${roll}@t.local`, passwordHash: "x", displayName: roll, role: "student", studentBatchName: "B-01", studentRoll: roll },
            });
        }
    }
    // From here on queries run as an ordinary role, so row-level security is
    // really applied (superusers skip it), as in production.
    await fixture.db.exec(
        `CREATE ROLE app_test NOLOGIN; GRANT USAGE ON SCHEMA public TO app_test;
         GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_test; SET ROLE app_test;`
    );
}, 120_000);

afterAll(async () => {
    await prisma?.$disconnect();
    await fixture?.stop();
});

describe("moving the two courses' books to one shelf", () => {
    it("merges the same book without adding its copies, and leaves other courses alone", async () => {
        const { books } = await lib.getStaffOverview(null);
        const rows = books.map((b) => [b.id, b.totalCopies, [...b.courseIds].sort().join("+"), b.category]).sort();
        expect(rows).toEqual([
            ["o1", 7, "other", null],
            ["s1", 4, "sales+tele", "Sales"],
            ["s2", 2, "sales+tele", null],
            ["t3", 1, "tele", null],
        ]);
        const history = await lib.getLoanHistory("tele", {});
        expect(history.loans.map((l) => [l.id, l.bookId, l.book.title])).toEqual([["old", "s1", "Shared Book"]]);
    });
});

describe("one count of copies for every course", () => {
    it("a book taken in one course is gone in the other", async () => {
        await ask(student("sales", "1"), "s2");
        const tele = await lib.getStudentLibrary(student("tele", "1"));
        expect(tele.books.find((b) => b.id === "s2")).toMatchObject({ total: 2, out: 1, available: 1 });

        await ask(student("tele", "1"), "s2");
        await expect(ask(student("sales", "2"), "s2")).rejects.toThrow("অ্যাভেলেবল নেই");

        const seen = (await lib.getStudentLibrary(student("sales", "2"))).books.find((b) => b.id === "s2")!;
        expect(seen.available).toBe(0);
        expect(seen.holders.map((h) => h.courseName).sort()).toEqual([null, "tele"].sort());
    });

    it("a course page shows its own loans only, but the true count", async () => {
        const sales = await lib.getStaffOverview("sales");
        expect(sales.activeLoans.map((l) => l.courseId)).toEqual(["sales"]);
        expect(sales.books.find((b) => b.id === "s2")).toMatchObject({ out: 2, outElsewhere: 1, courseIds: ["sales"] });
        expect(sales.books.some((b) => b.id === "t3" || b.id === "o1")).toBe(false);
        expect(sales.courses.map((c) => c.id)).toEqual(["sales"]);
        expect((await lib.getStaffOverview(null)).activeLoans).toHaveLength(2);
    });

    it("a student can't ask for a book that isn't in their course", async () => {
        await expect(ask(student("sales", "2"), "t3")).rejects.toThrow("পাওয়া যায়নি");
    });

    it("a course can't act on another course's loan; the central page can", async () => {
        const loan = (await lib.getStaffOverview("tele")).activeLoans[0];
        await expect(lib.staffLoanAction("sales", admin, { loanId: loan.id, action: "issue" })).rejects.toThrow("পাওয়া যায়নি");
        const courseId = await lib.courseOfLoan({ loanId: loan.id });
        expect(courseId).toBe("tele");
        await lib.staffLoanAction(courseId, admin, { loanId: loan.id, action: "issue" });
        await lib.staffLoanAction(courseId, admin, { loanId: loan.id, action: "lost" });
        expect(await centralBook("No Author")).toMatchObject({ total: 1, out: 1, available: 0 });
    });
});

describe("managing books centrally", () => {
    const base = { author: null, totalCopies: 3 };

    it("adds a book to the ticked courses and refuses a second copy of the title", async () => {
        await lib.createBook(admin, { ...base, title: "New One", courseIds: ["sales", "tele"] });
        expect((await centralBook("New One")).courseIds.sort()).toEqual(["sales", "tele"]);
        await expect(lib.createBook(admin, { ...base, title: " new  one ", courseIds: ["sales"] })).rejects.toThrow("আগেই আছে");
        await expect(lib.createBook(admin, { ...base, title: "X", courseIds: ["nope"] })).rejects.toThrow("কোর্সটি");
    });

    it("won't go below what is out anywhere, nor drop a course that still holds the book", async () => {
        await expect(lib.updateBook("s2", { totalCopies: 0 })).rejects.toThrow();
        await expect(lib.updateBook("s2", { courseIds: ["tele"] })).rejects.toThrow("sales");
        await expect(lib.updateBook("s2", { isArchived: true })).rejects.toThrow("archive");
    });

    it("keeps a course's history readable after the book leaves it", async () => {
        await lib.updateBook("s1", { courseIds: ["sales"] });
        expect((await lib.getStudentLibrary(student("tele", "2"))).books.some((b) => b.id === "s1")).toBe(false);
        expect((await lib.getLoanHistory("tele", {})).loans.some((l) => l.book.title === "Shared Book")).toBe(true);
        await expect(lib.deleteBook("s1")).rejects.toThrow("রেকর্ড");
    });

    it("bulk import adds copies to a known book, links the courses, and fills a new course", async () => {
        const rows = [{ line: 2, title: "Tele Only", copies: 2 }, { line: 3, title: "Bulk New", copies: 5 }];
        expect(await lib.bulkImportBooks(admin, rows, ["sales"])).toEqual({ created: 1, updated: 1, copiesAdded: 7 });
        expect(await centralBook("Tele Only")).toMatchObject({ total: 3 });
        expect((await centralBook("Tele Only")).courseIds.sort()).toEqual(["sales", "tele"]);

        const before = (await lib.getStaffOverview(null)).books;
        const { added } = await lib.addAllBooksToCourse("other");
        expect(added).toBe(before.filter((b) => !b.courseIds.includes("other")).length);
        expect((await lib.getStaffOverview("other")).books).toHaveLength(before.length);
    });

    it("the database itself refuses book links written from inside a course", async () => {
        const { withCourseContext } = await import("@/lib/db");
        await expect(
            withCourseContext({ courseId: "sales", isSuperAdmin: false }, (tx) =>
                tx.libraryBookCourse.create({ data: { bookId: "s1", courseId: "sales" } })
            )
        ).rejects.toThrow();
    });
});
