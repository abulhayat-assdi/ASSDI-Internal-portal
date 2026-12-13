import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getSessionUser, type JWTPayload } from "@/lib/auth";
import { withCourseContext } from "@/lib/db";
import { canManageNoticeBoard, canViewNoticeBoard } from "../access";
import { NoticeBoardError } from "./errors";

export type BoardSession = JWTPayload & { courseId: string };

/** Signed-in staff of a course (view) or a manager (manage); throws 401/403 otherwise. */
export async function requireBoardSession(req: NextRequest, level: "view" | "manage"): Promise<BoardSession> {
    const user = await getSessionUser(req);
    if (!user) throw new NoticeBoardError(401, "অনুগ্রহ করে আবার লগইন করুন।");
    if (!canViewNoticeBoard(user)) throw new NoticeBoardError(403, "নোটিশ বোর্ড শুধু শিক্ষক ও অ্যাডমিনদের জন্য।");
    if (level === "manage" && !canManageNoticeBoard(user)) {
        throw new NoticeBoardError(403, "নোটিশ বোর্ডে পরিবর্তন করার অনুমতি আপনার নেই।");
    }
    return user as BoardSession;
}

/** Runs fn inside the course's RLS context. */
export function inCourse<T>(courseId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, timeout?: number): Promise<T> {
    return withCourseContext({ courseId, isSuperAdmin: false }, fn, timeout ? { timeout, maxWait: 10_000 } : undefined);
}

export async function readJson(req: NextRequest): Promise<unknown> {
    const text = await req.text();
    if (!text.trim()) return {};
    try {
        return JSON.parse(text);
    } catch {
        throw new NoticeBoardError(400, "অনুরোধের তথ্য পড়া যায়নি।");
    }
}

export function actorOf(user: JWTPayload): { id: string; name: string } {
    return { id: user.id, name: user.displayName || user.email || "" };
}

/** Error → JSON response. NoticeBoardError keeps its status/message; anything else is logged. */
export function errorResponse(error: unknown, label: string): NextResponse {
    if (error instanceof NoticeBoardError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2028") {
            return NextResponse.json({ error: "সার্ভার এখন ব্যস্ত, কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 503 });
        }
        if (error.code === "P2002") {
            return NextResponse.json({ error: "একই নামে আগে থেকেই একটি আছে।" }, { status: 409 });
        }
        if (error.code === "P2025") {
            return NextResponse.json({ error: "তথ্যটি পাওয়া যায়নি।" }, { status: 404 });
        }
    }
    console.error(`[notice-board] ${label}:`, error);
    return NextResponse.json({ error: "কিছু একটা ভুল হয়েছে, আবার চেষ্টা করুন।" }, { status: 500 });
}
