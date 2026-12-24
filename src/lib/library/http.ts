import "server-only";

import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getServerSessionUser, hasRequiredPermission, isAdmin, isTeacherOrAdmin, type JWTPayload } from "@/lib/auth";
import { LibraryError } from "./server";

/** Turns a thrown LibraryError into its message; anything else is a 500. */
export function libraryErrorResponse(error: unknown, label: string) {
    if (error instanceof LibraryError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // Couldn't get a DB connection in time (many people at once): nothing was saved.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2028") {
        return NextResponse.json({ error: "সার্ভার এখন ব্যস্ত, কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 503 });
    }
    console.error(`[library] ${label}:`, error);
    return NextResponse.json({ error: "কিছু একটা ভুল হয়েছে, আবার চেষ্টা করুন।" }, { status: 500 });
}

export type CourseSession = JWTPayload & { courseId: string };

/** A signed-in student tied to a course, else null. */
export async function librarySessionStudent(): Promise<CourseSession | null> {
    const session = await getServerSessionUser();
    if (!session || session.role !== "student" || !session.courseId) return null;
    return session as CourseSession;
}

/** Staff holding the Library permission in their course, else null. */
export async function librarySessionStaff(): Promise<CourseSession | null> {
    const session = await getServerSessionUser();
    if (!session || !isTeacherOrAdmin(session) || !session.courseId) return null;
    if (!hasRequiredPermission(session, "admin_library")) return null;
    return session as CourseSession;
}

/**
 * An admin allowed to run the central library (every course's books and loans),
 * or the super admin, else null.
 */
export async function librarySessionCentral(): Promise<JWTPayload | null> {
    const session = await getServerSessionUser();
    if (!session || !isAdmin(session) || !hasRequiredPermission(session, "library_central")) return null;
    return session;
}

export const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
