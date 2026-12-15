import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, canManageCompetitions } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const select = { publicToken: true, publicShowNames: true } as const;
const reply = (c: { publicToken: string | null; publicShowNames: boolean }) =>
  NextResponse.json(
    { token: c.publicToken, showNames: c.publicShowNames },
    { headers: { "Cache-Control": "no-store" } },
  );

export async function GET(req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const user = await getSessionUser(req);
    if (!user || !canManageCompetitions(user) || !user.courseId)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const courseId = user.courseId;
    const found = await withCourseContext({ courseId, isSuperAdmin: false }, (tx) =>
      tx.competition.findFirst({ where: { id, courseId, kind: "form" }, select }),
    );
    return found
      ? reply(found)
      : NextResponse.json({ error: "Competition not found" }, { status: 404 });
  } catch (error) {
    console.error("Failed to load share link:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Turns the public results link on or off. Turning it on keeps an existing link
 * unless `renew` is set, which makes the old one stop working.
 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const user = await getSessionUser(req);
    if (!user || !canManageCompetitions(user) || !user.courseId)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const courseId = user.courseId;
    const body = await req.json().catch(() => null);
    if (typeof body?.enabled !== "boolean")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    const saved = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
      const current = await tx.competition.findFirst({
        where: { id, courseId, kind: "form" },
        select,
      });
      if (!current) return null;
      const keep = current.publicToken && body.renew !== true;
      return tx.competition.update({
        where: { id, courseId, kind: "form" },
        data: {
          publicToken: !body.enabled
            ? null
            : keep
              ? current.publicToken
              : randomBytes(32).toString("hex"),
          ...(typeof body.showNames === "boolean" ? { publicShowNames: body.showNames } : {}),
        },
        select,
      });
    });
    return saved
      ? reply(saved)
      : NextResponse.json({ error: "Competition not found" }, { status: 404 });
  } catch (error) {
    console.error("Failed to update share link:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
