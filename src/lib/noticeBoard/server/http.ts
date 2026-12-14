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
    if (!user) throw new NoticeBoardError(401, "Please log in again.");
    if (!canViewNoticeBoard(user)) throw new NoticeBoardError(403, "The notice board is for teachers and admins only.");
    if (level === "manage" && !canManageNoticeBoard(user)) {
        throw new NoticeBoardError(403, "You don't have permission to change the notice board.");
    }
    return user as BoardSession;
}

/** Runs fn inside the course's RLS context. */
/**
 * The board fires several requests at once (meta, list, tab counts, my tasks,
 * plus the global sidebar/profile calls). With Prisma's default 2 s maxWait a
 * small connection pool turned that burst into 503s; queue up to 10 s instead.
 */
export function inCourse<T>(courseId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, timeout?: number): Promise<T> {
    return withCourseContext({ courseId, isSuperAdmin: false }, fn, { maxWait: 10_000, ...(timeout ? { timeout } : {}) });
}

export async function readJson(req: NextRequest): Promise<unknown> {
    const text = await req.text();
    if (!text.trim()) return {};
    try {
        return JSON.parse(text);
    } catch {
        throw new NoticeBoardError(400, "Couldn't read the request.");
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
            return NextResponse.json({ error: "The server is busy. Please try again in a moment." }, { status: 503 });
        }
        if (error.code === "P2002") {
            return NextResponse.json({ error: "Something with this name already exists." }, { status: 409 });
        }
        if (error.code === "P2025") {
            return NextResponse.json({ error: "Not found." }, { status: 404 });
        }
    }
    console.error(`[notice-board] ${label}:`, error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
