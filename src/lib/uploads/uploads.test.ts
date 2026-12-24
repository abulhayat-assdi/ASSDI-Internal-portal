import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { UploadIncompleteError, discardUpload, oncePerRequest, readUploadForm, saveChunk } from "./server";
import { decodeFileRef, encodeFileRef } from "./shared";

const USER = "user-1";
let base: string;
const saved = process.env.LOCAL_STORAGE_PATH;

beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), "asm-uploads-"));
    process.env.LOCAL_STORAGE_PATH = base;
});
afterAll(() => {
    if (saved === undefined) delete process.env.LOCAL_STORAGE_PATH;
    else process.env.LOCAL_STORAGE_PATH = saved;
    fs.rmSync(base, { recursive: true, force: true });
});

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const formRequest = (fields: Record<string, string | File>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return new Request("http://x/", { method: "POST", body: form });
};

describe("resumable uploads", () => {
    it("joins pieces, tolerates repeats and reports where to continue after a gap", async () => {
        expect(await saveChunk(USER, id(1), 0, Buffer.from("hello "))).toEqual({ stored: true, received: 6 });
        expect(await saveChunk(USER, id(1), 9, Buffer.from("x"))).toEqual({ stored: false, received: 6 });
        expect(await saveChunk(USER, id(1), 6, Buffer.from("world"))).toEqual({ stored: true, received: 11 });
        // The answer to the first piece was lost and it is sent again.
        expect(await saveChunk(USER, id(1), 0, Buffer.from("hello "))).toEqual({ stored: true, received: 11 });

        const ref = encodeFileRef({ id: id(1), name: "নোট.txt", size: 11, type: "text/plain" });
        const form = await readUploadForm(formRequest({ category: "homework", file: ref }), USER);
        const file = form.get("file") as File;
        expect([file.name, file.type, await file.text(), form.get("category")]).toEqual(["নোট.txt", "text/plain", "hello world", "homework"]);
    });

    it("refuses unfinished files and other people's uploads", async () => {
        await saveChunk(USER, id(2), 0, Buffer.from("abc"));
        const ask = (size: number, user: string) =>
            readUploadForm(formRequest({ file: encodeFileRef({ id: id(2), name: "a.txt", size, type: "" }) }), user);
        await expect(ask(5, USER)).rejects.toBeInstanceOf(UploadIncompleteError);
        await expect(ask(3, "user-2")).rejects.toBeInstanceOf(UploadIncompleteError);
        await discardUpload(USER, id(2));
        await expect(ask(3, USER)).rejects.toBeInstanceOf(UploadIncompleteError);
    });

    it("passes ordinary forms through and ignores malformed references", async () => {
        const form = await readUploadForm(formRequest({ a: "text", file: new File(["z"], "z.txt") }), USER);
        expect(form.get("a")).toBe("text");
        expect(await (form.get("file") as File).text()).toBe("z");
        expect(decodeFileRef(encodeFileRef({ id: "../../../etc/passwd", name: "a", size: 1, type: "" }))).toBeNull();
        expect(decodeFileRef("__chunked_upload__:{bad")).toBeNull();
    });

    it("runs a repeated request once, but lets a failed one run again", async () => {
        let runs = 0;
        const work = async () => ++runs;
        expect(await Promise.all([oncePerRequest("k", work), oncePerRequest("k", work)])).toEqual([1, 1]);
        await expect(oncePerRequest("f", async () => { throw new Error("no"); })).rejects.toThrow("no");
        expect(await oncePerRequest("f", async () => "ok")).toBe("ok");
    });
});
