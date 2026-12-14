import "server-only";
import type { Prisma } from "@prisma/client";
import { DAY_MS, fromDhaka } from "../time";
import type { NoticeEventDTO, NoticeEventDetailDTO, NoticeScope } from "../types";
import { badRequest, notFound } from "./errors";
import { eventDetailInclude, eventInclude, toEventDetailDTO, toEventDTO } from "./mappers";
import { isValidDateKey } from "./recurrence";
import { matchesScope, rangeBounds, sortForScope } from "./timeInput";

type Tx = Prisma.TransactionClient;

export const LIST_CAP = 500;

export interface ListParams {
    from?: string | null;
    to?: string | null;
    categoryId?: string | null;
    batchId?: string | null;
    q?: string | null;
    scope?: string | null;
    mine?: boolean;
}

export function parseScope(raw: string | null | undefined): NoticeScope {
    if (!raw) return "all";
    if (raw === "upcoming" || raw === "ongoing" || raw === "finished" || raw === "all") return raw;
    throw badRequest("Invalid scope.");
}

export async function listEvents(tx: Tx, courseId: string, userId: string, p: ListParams, now = new Date()): Promise<NoticeEventDTO[]> {
    const scope = parseScope(p.scope);
    const and: Prisma.NoticeEventWhereInput[] = [{ courseId }];

    // Date window [from 00:00, to+1 00:00) in Dhaka; overlap is checked exactly below.
    let windowStart: Date | null = null;
    let windowEnd: Date | null = null;
    if (p.from) {
        if (!isValidDateKey(p.from)) throw badRequest("Invalid \"from\" date.");
        windowStart = fromDhaka(p.from);
    }
    if (p.to) {
        if (!isValidDateKey(p.to)) throw badRequest("Invalid \"to\" date.");
        windowEnd = new Date(fromDhaka(p.to).getTime() + DAY_MS);
    }
    if (windowStart && windowEnd && windowEnd <= windowStart) throw badRequest("The \"from\" date can't be after the \"to\" date.");
    if (windowEnd) and.push({ startAt: { lt: windowEnd } });
    if (windowStart) {
        // Coarse: anything that could still be running at windowStart (all-day / open end add ≤ 1 day).
        const slack = new Date(windowStart.getTime() - DAY_MS);
        and.push({ OR: [{ startAt: { gte: slack } }, { endAt: { gte: slack } }] });
    }

    if (p.categoryId) and.push({ categoryId: p.categoryId });
    if (p.batchId) and.push({ batches: { some: { batchId: p.batchId } } });
    const q = p.q?.trim();
    if (q) {
        and.push({
            OR: [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
                { location: { contains: q, mode: "insensitive" } },
            ],
        });
    }
    if (p.mine) and.push({ OR: [{ assignees: { some: { userId } } }, { recipients: { some: { userId } } }] });

    // Coarse scope pre-filter so the cap does not cut off what the tab needs.
    const slackNow = new Date(now.getTime() - DAY_MS);
    if (scope === "upcoming") and.push({ status: "scheduled", startAt: { gt: slackNow } });
    if (scope === "ongoing") {
        and.push({ status: "scheduled", startAt: { lte: now } });
        and.push({ OR: [{ endAt: { gte: slackNow } }, { endAt: null, startAt: { gte: slackNow } }] });
    }

    const rows = await tx.noticeEvent.findMany({
        where: { AND: and },
        include: eventInclude,
        orderBy: [{ pinned: "desc" }, { startAt: scope === "finished" ? "desc" : "asc" }],
        take: scope === "finished" || scope === "all" ? 2000 : 1000,
    });

    const filtered = rows.filter((r) => {
        if (windowStart && rangeBounds(r).end <= windowStart) return false;
        return matchesScope(r, scope, now);
    });
    return sortForScope(filtered, scope).slice(0, LIST_CAP).map(toEventDTO);
}

export async function getEventDetail(tx: Tx, courseId: string, id: string, canManage: boolean): Promise<NoticeEventDetailDTO> {
    const row = await tx.noticeEvent.findFirst({ where: { id, courseId }, include: eventDetailInclude });
    if (!row) throw notFound();
    return toEventDetailDTO(row, canManage);
}
