import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  Prisma,
  type IncubationProgram,
  type IncubationRecord,
} from "@prisma/client";
import { z } from "zod";
import type { JWTPayload } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isFeatureEnabled } from "@/lib/features";
import {
  checkTransition,
  incubationState,
  acceptsStudentEntries,
  isProgramLocked,
  lockedMessage,
  PROGRAM_STATUSES,
} from "./lifecycle";
import { compareBatchNames } from "@/lib/batchOptions";
import { loadRunningBatches } from "@/lib/batchOptionsServer";
import { withCourseContext } from "@/lib/db";
import { endTracks } from "@/lib/tracking/tracks";
import { buildMonitor, issuesFor } from "./monitor";
import { buildReport } from "./report";
import { RESULT_METRIC, rankTeams } from "./results";
import { sheetSave } from "./sheet";
import { catalogCommand, catalogUsage, CATALOG_ACTIONS } from "./catalog-server";
import { groupKey } from "./catalog";
import { autoCheckoutStale } from "./auto-checkout";
import {
  calculateLedger,
  explainStockError,
  decimal,
  FINANCIAL_KINDS,
  insist,
  IncubationError,
  isLate,
  scaled,
  todayDhaka,
  validDate,
  type Entry,
  type EntryData,
  type RecordKind,
} from "./domain";

type Tx = Prisma.TransactionClient;
export type Actor = JWTPayload & { courseId: string };
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const text = z.string().trim().min(1).max(500);
const id = z.string().min(1).max(100);
const day = z.string().refine(validDate, "Enter a valid date.");
const numberText = z.union([z.string(), z.number()]).transform(String);
// FGD findings / next actions: any number of lines (blank ones are dropped).
const fgdLines = z
  .array(z.string().trim().max(1000, "Each FGD line can be at most 1000 characters."))
  .max(50, "An FGD can have at most 50 findings and 50 actions.")
  .transform((a) => a.filter(Boolean));
const entryDataSchema = z
  .object({
    lines: z
      .array(
        z.object({
          productId: id,
          quantity: numberText,
          unitPrice: numberText.optional(),
          cash: numberText.optional(),
        }),
      )
      .max(100)
      .optional(),
    amount: numberText.optional(),
    reason: z.string().max(2000).optional(),
    note: z.string().max(5000).optional(),
    voucherId: id.optional(),
    // Transfer handover: the sender confirms the goods, the receiver confirms receipt.
    senderConfirmed: z.boolean().optional(),
    receiverConfirmed: z.boolean().optional(),
    areaId: id.optional(),
    categoryId: id.optional(),
    expenseType: z.string().max(100).optional(),
    sourceId: id.optional(),
    saleable: z.boolean().optional(),
    session: z.string().max(100).optional(),
    round: z.string().max(100).optional(),
    findings: fgdLines.optional(),
    actions: fgdLines.optional(),
    segment: z.string().max(500).optional(),
    objections: z.string().max(2000).optional(),
    whyBought: z.string().max(2000).optional(),
    bestArea: z.string().max(500).optional(),
  })
  .strict();
export const settingsSchema = z
  .object({
    sprintDays: z.number().int().min(1).max(365),
    enforceCategory: z.boolean(),
    maxFieldHours: z.number().min(0.25).max(168).nullable(),
    trackingMinutes: z.number().int().min(1).max(60),
    retentionDays: z.number().int().min(1).max(730),
    expenseTypes: z.array(text).min(1).max(30),
    sessions: z.array(text).max(30).default([]),
    sessionsRequired: z.boolean().default(false),
    segments: z.array(text).max(50).default([]),
    objections: z.array(text).max(50).default([]),
    fgdRequiredCount: z.number().int().min(1).max(3).default(1),
    whyBoughtRequired: z.boolean().default(false),
    salesReminder: z.boolean().default(true),
    fgdEveryDays: z.number().int().min(1).max(30).nullable().default(null),
  })
  .strict();
export const isManager = (a: JWTPayload) =>
  ["teacher", "admin", "super_admin"].includes(a.role) &&
  (a.role === "teacher" ||
    hasPermission(a.role, a.permissions, "admin_incubation") ||
    hasPermission(a.role, a.permissions, "business_incubation") ||
    hasPermission(a.role, a.permissions, "admin_competitions"));
export const isSupervisor = (a: JWTPayload) =>
  isManager(a) || hasPermission(a.role, a.permissions, "business_incubation");
export async function featureTx<T>(actor: Actor, fn: (tx: Tx) => Promise<T>) {
  return withCourseContext(
    { courseId: actor.courseId, isSuperAdmin: false },
    async (tx) => {
      const course = await tx.course.findUnique({
        where: { id: actor.courseId },
        select: { settings: true },
      });
      insist(
        course && isFeatureEnabled(course.settings, "business_incubation"),
        "Business Incubation is not enabled for this course.",
        403,
      );
      insist(
        actor.role === "student" || isSupervisor(actor),
        "You do not have permission for this action.",
        403,
      );
      return fn(tx);
    },
    { timeout: 30000, maxWait: 10000 },
  );
}
/** Batches a program can be given; the form hides the finished ones until asked. */
async function programBatches(tx: Tx, courseId: string) {
  const rows = await tx.batchStudent.findMany({
    where: { courseId },
    distinct: ["batchName"],
    select: { batchName: true },
  });
  const running = new Set((await loadRunningBatches(tx, courseId)).map((b) => b.name));
  return rows
    .map((r) => ({ batchName: r.batchName, running: running.has(r.batchName) }))
    .sort((a, b) => compareBatchNames(a.batchName, b.batchName));
}

async function studentIdentity(tx: Tx, actor: Actor) {
  const u = await tx.user.findUnique({
    where: { id: actor.id },
    select: { studentBatchName: true, studentRoll: true },
  });
  return tx.batchStudent.findFirst({
    where: {
      courseId: actor.courseId,
      batchName: u?.studentBatchName || "",
      roll: u?.studentRoll || "",
    },
    select: { id: true, name: true, roll: true, batchName: true },
  });
}
export async function accessProgram(
  tx: Tx,
  actor: Actor,
  programId: string,
  lock = false,
) {
  if (lock)
    await tx.$queryRaw`SELECT id FROM incubation_programs WHERE id=${programId} AND course_id=${actor.courseId} FOR UPDATE`;
  const program = await tx.incubationProgram.findUnique({
    where: { id: programId, courseId: actor.courseId },
  });
  insist(program && !program.deletedAt, "Program not found.", 404);
  let member = null;
  if (actor.role === "student") {
    insist(
      program.status !== "draft",
      "This competition has not been published yet.",
      403,
    );
    const student = await studentIdentity(tx, actor);
    member = student
      ? await tx.incubationMember.findUnique({
          where: { programId_studentId: { programId, studentId: student.id } },
          include: { team: true },
        })
      : null;
    insist(
      member &&
        member.team.active &&
        (program.batchNames as string[]).includes(member.batchName),
      "You have not been added to an active team in this program.",
      403,
    );
  } else
    insist(
      isManager(actor) || (program.staffIds as string[]).includes(actor.id),
      "You do not have permission to supervise this program.",
      403,
    );
  return { program, member };
}
export async function audit(
  tx: Tx,
  a: Actor,
  pid: string,
  action: string,
  entityId: string,
  before: unknown,
  after: unknown,
  reason = "",
) {
  return tx.incubationAudit.create({
    data: {
      courseId: a.courseId,
      programId: pid,
      action,
      entityId,
      actorId: a.id,
      actorName: a.displayName,
      reason,
      before: before ? json(before) : Prisma.DbNull,
      after: after ? json(after) : Prisma.DbNull,
    },
  });
}
const asEntry = (r: IncubationRecord): Entry => ({
  ...r,
  data: r.data as EntryData,
});
/** Every team's sprint dates: purchases inside a sprint count as stock for the whole sprint. */
export function stockWindows(tx: Tx, programId: string) {
  return tx.incubationSprint.findMany({
    where: { programId },
    select: { teamId: true, startDate: true, endDate: true },
  });
}
async function ledger(
  tx: Tx,
  programId: string,
  replacement?: IncubationRecord,
  // A late transfer still waiting for teacher review: check it now as if it
  // were already waiting for the receiving team, so the student sees a stock
  // problem at submit time instead of the teacher at approval time.
  extraPending?: IncubationRecord,
) {
  const [records, products, sprints] = await Promise.all([
    tx.incubationRecord.findMany({ where: { programId, status: "posted" } }),
    tx.incubationCatalog.findMany({ where: { programId, kind: "product" } }),
    stockWindows(tx, programId),
  ]);
  const all = replacement
    ? [...records.filter((r) => r.id !== replacement.id), replacement]
    : records;
  let computed: ReturnType<typeof calculateLedger>;
  try {
    computed = calculateLedger(all.map(asEntry), products, { sprints });
  } catch (e) {
    // Name the team that ran short, so staff know where to look.
    if (e instanceof IncubationError && typeof e.details?.teamId === "string") {
      const team = await tx.incubationTeam.findUnique({
        where: { id: e.details.teamId },
        select: { name: true },
      });
      if (team)
        throw new IncubationError(`Team "${team.name}" — ${e.message}`, e.status, {
          ...e.details,
          teamName: team.name,
        });
    }
    throw e;
  }
  const pending = await tx.incubationRecord.findMany({
    where: { programId, kind: "transfer", status: "transfer_pending" },
  });
  if (extraPending && !pending.some((r) => r.id === extraPending.id))
    pending.push(extraPending);
  const reserved: Record<string, number> = {};
  for (const r of pending)
    for (const l of (r.data as EntryData).lines || []) {
      const key = `${r.teamId}|${l.productId}`;
      reserved[key] = (reserved[key] || 0) + scaled(l.quantity, 3);
    }
  for (const [key, q] of Object.entries(reserved)) {
    const have = computed.stocks[key]?.quantity || 0;
    if (have >= q) continue;
    // Name the team and product so staff/students know exactly what to fix
    // (e.g. the same product added on several lines adding up to more than
    // the team owns).
    const [teamId, productId] = key.split("|");
    const team = await tx.incubationTeam.findUnique({
      where: { id: teamId },
      select: { name: true },
    });
    const p = products.find((x) => x.id === productId);
    const product = p
      ? [p.name, p.variant].filter(Boolean).join(" · ")
      : "Product";
    throw new IncubationError(
      `Team "${team?.name ?? "?"}" — ${product}: not enough stock for transfers waiting to be accepted (in stock: ${decimal(have, 3)}, in transfers: ${decimal(q, 3)}).`,
      400,
      { code: "transfer_reserve_short", teamId, productId },
    );
  }
  return { ...computed, reserved };
}
/** Stock each team has promised in transfers still waiting to be accepted. */
function reservedStock(waiting: Pick<IncubationRecord, "teamId" | "data">[]) {
  const reserved: Record<string, number> = {};
  for (const r of waiting)
    for (const l of (r.data as EntryData).lines || []) {
      const key = `${r.teamId}|${l.productId}`;
      reserved[key] = (reserved[key] || 0) + scaled(l.quantity, 3);
    }
  return reserved;
}
/**
 * Late entries used to wait as "pending" for a teacher's approval; they are now
 * posted directly. This posts each old pending entry, oldest first, that still
 * passes every check (same validation and stock/cash ledger as a new entry).
 * Any entry that would break the accounts stays pending, so staff can still
 * approve or reject it with `review_late`. Safe to run any number of times.
 */
export async function postPendingLate(
  tx: Tx,
  actor: Actor,
  program: IncubationProgram,
) {
  const pending = await tx.incubationRecord.findMany({
    where: { programId: program.id, status: "pending" },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  if (!pending.length) return 0;
  const [posted, waiting, products, sprints] = await Promise.all([
    tx.incubationRecord.findMany({
      where: { programId: program.id, status: "posted" },
    }),
    tx.incubationRecord.findMany({
      where: { programId: program.id, kind: "transfer", status: "transfer_pending" },
    }),
    tx.incubationCatalog.findMany({
      where: { programId: program.id, kind: "product" },
    }),
    stockWindows(tx, program.id),
  ]);
  const entries = posted.map(asEntry);
  let count = 0;
  for (const r of pending) {
    const next = {
      ...r,
      status: r.kind === "transfer" ? "transfer_pending" : "posted",
    };
    try {
      await validateData(tx, program, r);
      const candidate =
        next.status === "posted" ? [...entries, asEntry(next)] : entries;
      const { stocks } = calculateLedger(candidate, products, { sprints });
      const reserving = next.status === "posted" ? waiting : [...waiting, next];
      if (
        Object.entries(reservedStock(reserving)).some(
          ([key, q]) => (stocks[key]?.quantity || 0) < q,
        )
      )
        continue;
    } catch {
      continue; // Still not valid: leave it for staff review.
    }
    const done = await tx.incubationRecord.updateMany({
      where: { id: r.id, status: "pending" },
      data: { status: next.status },
    });
    if (!done.count) continue;
    if (next.status === "posted") entries.push(asEntry(next));
    else waiting.push(next);
    await audit(
      tx,
      actor,
      program.id,
      "record.auto_posted",
      r.id,
      r,
      next,
      "Late entries no longer need approval; posted after passing the stock and cash checks.",
    );
    count++;
  }
  if (count) await ledger(tx, program.id);
  return count;
}
function financialAccess(
  actor: Actor,
  member: { isLead: boolean; teamId: string } | null,
  teamId: string,
  kind: string,
) {
  if (actor.role !== "student") {
    insist(isSupervisor(actor), "Permission denied.", 403);
    return;
  }
  insist(
    member?.teamId === teamId,
    "You can only submit entries for your own team.",
    403,
  );
  if (FINANCIAL_KINDS.includes(kind as RecordKind))
    insist(member.isLead, "Only the team lead can submit financial entries.", 403);
  insist(
    kind !== "fund",
    "Funding is recorded by authorised staff only.",
    403,
  );
}
async function validateData(
  tx: Tx,
  program: IncubationProgram,
  r: Pick<
    IncubationRecord,
    "id" | "teamId" | "targetTeamId" | "date" | "kind"
  > & { data: unknown },
) {
  const d = entryDataSchema.parse(r.data),
    cfg = settingsSchema.parse(program.settings);
  insist(
    validDate(r.date) &&
      r.date >= program.startDate &&
      r.date <= todayDhaka() &&
      (!program.endDate || r.date <= program.endDate),
    "The date must be within the program period; future dates are not allowed.",
  );
  const team = await tx.incubationTeam.findFirst({
    where: {
      id: r.teamId,
      programId: program.id,
      ...(r.id === "new" ? { active: true } : {}),
    },
  });
  insist(team, "Select an active team.");
  if (d.voucherId) {
    const asset = await tx.incubationAttachment.findFirst({
      where: {
        id: d.voucherId,
        programId: program.id,
        OR: [
          { teamId: r.teamId },
          { teamId: null },
          ...(r.kind === "transfer" && r.targetTeamId
            ? [{ teamId: r.targetTeamId }]
            : []),
        ],
      },
    });
    insist(asset, "Select a valid voucher for this team.");
  }
  if (r.kind === "purchase")
    insist(d.voucherId, "A voucher upload is required for purchases.");
  // Goods sent back to an outside merchant need the merchant's voucher. (Older
  // returns saved before this rule can still be corrected without one.)
  if (r.kind === "supplier_return" && r.id === "new")
    insist(d.voucherId, "A voucher upload is required for supplier returns.");
  // A new transfer needs a photo of the handwritten product list signed by the
  // receiving team, and the sender's confirmation. (Older transfers stay valid.)
  if (r.kind === "transfer" && r.id === "new") {
    insist(
      d.voucherId,
      "A voucher photo is required for transfers (the product list signed by the receiving team).",
    );
    insist(
      d.senderConfirmed === true,
      "Confirm that all products are correct and being handed over to the receiving team.",
    );
  }
  if (
    ["supplier_return", "transfer", "damage", "customer_refund"].includes(
      r.kind,
    )
  )
    insist(
      (d.reason || "").trim().length >= 3,
      "Enter a reason for the return, damage or refund.",
    );
  if (
    [
      "purchase",
      "sale",
      "supplier_return",
      "transfer",
      "damage",
      "customer_refund",
    ].includes(r.kind)
  ) {
    insist(d.lines?.length, "Add at least one product.");
    const prods = await tx.incubationCatalog.findMany({
      where: {
        programId: program.id,
        kind: "product",
        id: { in: d.lines.map((l) => l.productId) },
      },
    });
    // A product that has variants must be bought as one of its variants. Stock already
    // held under the plain product can still be sold, returned or moved, so it never
    // gets stuck (the ledger still refuses anything beyond the stock on hand).
    const bases = prods.filter((p) => !p.variant);
    const needsVariant = new Set(
      r.id === "new" && r.kind === "purchase" && bases.length
        ? (
            await tx.incubationCatalog.findMany({
              where: {
                programId: program.id,
                kind: "product",
                variant: { not: "" },
                OR: bases.map((p) => ({
                  parentId: p.parentId,
                  name: { equals: p.name, mode: "insensitive" as const },
                })),
              },
              select: { parentId: true, name: true },
            })
          ).map(groupKey)
        : [],
    );
    for (const l of d.lines) {
      const p = prods.find((p) => p.id === l.productId);
      insist(p, "Product not found.");
      insist(
        p.variant || !needsVariant.has(groupKey(p)),
        `${p.name}: select a variant.`,
      );
      insist(scaled(l.quantity, 3) > 0, "Quantity must be greater than zero.");
      if (r.kind !== "damage") scaled(l.unitPrice);
    }
    if (r.kind === "purchase" && cfg.enforceCategory) {
      const sprint = await tx.incubationSprint.findFirst({
        where: {
          programId: program.id,
          teamId: r.teamId,
          startDate: { lte: r.date },
          endDate: { gte: r.date },
        },
      });
      insist(
        sprint && prods.every((p) => p.parentId === sprint.categoryId),
        "Only products from the category assigned for that date can be purchased.",
      );
    }
  }
  if (r.kind === "sale" || d.areaId)
    insist(
      d.areaId &&
        (await tx.incubationCatalog.findFirst({
          where: { id: d.areaId, programId: program.id, kind: "area" },
        })),
      "Select an area.",
    );
  if (r.kind === "expense")
    insist(
      cfg.expenseTypes.includes(d.expenseType || ""),
      "Select an expense type.",
    );
  if (["expense", "fund", "repayment", "cash_count"].includes(r.kind))
    scaled(d.amount);
  if (r.kind === "customer_refund")
    insist(
      d.sourceId &&
        (await tx.incubationRecord.findFirst({
          where: {
            id: d.sourceId,
            programId: program.id,
            teamId: r.teamId,
            kind: "sale",
            status: "posted",
            date: { lte: r.date },
          },
        })),
      "Select the original sale from this team.",
    );
  if (r.kind !== "transfer")
    insist(!r.targetTeamId, "Only a transfer can name a receiving team.");
  if (d.categoryId)
    insist(
      await tx.incubationCatalog.findFirst({
        where: { id: d.categoryId, programId: program.id, kind: "category" },
        select: { id: true },
      }),
      "Select a valid category.",
    );
  if (r.kind === "transfer")
    insist(
      r.targetTeamId &&
        r.targetTeamId !== r.teamId &&
        (await tx.incubationTeam.findFirst({
          where: { id: r.targetTeamId, programId: program.id, active: true },
        })),
      "Select the receiving team.",
    );
  const settings = settingsSchema.parse(program.settings);
  if (r.kind === "sale")
    insist(
      !settings.sessionsRequired ||
        (!!d.session && settings.sessions.includes(d.session)),
      "Select a sales session.",
    );
  if (d.session && settings.sessions.length)
    insist(
      settings.sessions.includes(d.session),
      "Select a valid session.",
    );
  if (r.kind === "fgd")
    insist(
      (d.findings?.length || 0) + (d.actions?.length || 0) > 0,
      "Write at least one finding or next action for the FGD.",
    );
  if (r.kind === "insight")
    insist(
      d.segment &&
        d.objections &&
        d.bestArea &&
        (!settings.whyBoughtRequired || d.whyBought),
      "Fill in all market insight fields.",
    );
  if (r.kind === "insight") {
    insist(
      !settings.segments.length || settings.segments.includes(d.segment || ""),
      "Select a valid customer segment.",
    );
    insist(
      !settings.objections.length ||
        settings.objections.includes(d.objections || ""),
      "Select a valid objection.",
    );
  }
  return d;
}
export async function overview(
  actor: Actor,
  programId?: string,
  options: { fullHistory?: boolean } = {},
) {
  return featureTx(actor, async (tx) => {
    // Close sessions left open past 23:00 Dhaka even if the scheduled run was missed.
    await autoCheckoutStale(tx, {
      courseId: actor.courseId,
      ...(actor.role === "student" ? { userId: actor.id } : {}),
    });
    const manager = isManager(actor),
      supervisor = isSupervisor(actor);
    const student =
      actor.role === "student" ? await studentIdentity(tx, actor) : null;
    const programs = await tx.incubationProgram.findMany({
      where: {
        courseId: actor.courseId,
        deletedAt: null,
        ...(actor.role === "student"
          ? {
              status: { not: "draft" },
              batchNames: {
                array_contains: student?.batchName
                  ? [student.batchName]
                  : ["__none__"],
              },
            }
          : manager
            ? {}
            : { staffIds: { array_contains: [actor.id] } }),
      },
      orderBy: { createdAt: "desc" },
    });
    const safePrograms = programs.map(({ publicTokenHash, ...p }) =>
      actor.role === "student"
        ? {
            id: p.id,
            competitionId: p.competitionId,
            name: p.name,
            description: p.description,
            startDate: p.startDate,
            endDate: p.endDate,
            status: p.status,
            batchNames: student ? [student.batchName] : [],
          }
        : p,
    );
    if (!programId)
      return {
        programs: safePrograms,
        manager,
        supervisor,
        batches: manager
          ? await programBatches(tx, actor.courseId)
          : [],
        staff: manager
          ? await tx.user.findMany({
              where: {
                courseId: actor.courseId,
                role: { in: ["teacher", "admin"] },
                deletedAt: null,
              },
              select: { id: true, displayName: true },
            })
          : [],
      };
    const { program, member } = await accessProgram(tx, actor, programId);
    // One-time clean-up of late entries left waiting for approval under the old rule.
    if (!member && supervisor && !isProgramLocked(program.status))
      await postPendingLate(tx, actor, program);
    const teamWhere = member ? { teamId: member.teamId } : {};
    const [
      teams,
      catalog,
      sprints,
      records,
      corrections,
      fields,
      attachments,
      history,
      roster,
      staff,
    ] = await Promise.all([
      tx.incubationTeam.findMany({
        where: { programId, ...(member ? { id: member.teamId } : {}) },
        include: { members: true },
        orderBy: { name: "asc" },
      }),
      tx.incubationCatalog.findMany({
        where: { programId },
        orderBy: [{ kind: "asc" }, { name: "asc" }],
      }),
      tx.incubationSprint.findMany({
        where: { programId, ...teamWhere },
        orderBy: { startDate: "asc" },
      }),
      tx.incubationRecord.findMany({
        where: {
          programId,
          ...(member && !member.isLead
            ? { kind: { in: ["fgd", "insight"] }, enteredBy: actor.id }
            : {}),
          ...(member
            ? {
                OR: [
                  { teamId: member.teamId },
                  { targetTeamId: member.teamId },
                ],
              }
            : {}),
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      }),
      tx.incubationCorrection.findMany({
        where: {
          programId,
          ...(member
            ? member.isLead
              ? { record: { teamId: member.teamId } }
              : { requestedBy: actor.id }
            : {}),
        },
        orderBy: { createdAt: "desc" },
      }),
      tx.incubationFieldSession.findMany({
        where: {
          programId,
          ...(member
            ? member.isLead
              ? { teamId: member.teamId }
              : { userId: actor.id }
            : {}),
        },
        include: { pings: { orderBy: { capturedAt: "desc" }, take: 1 } },
        orderBy: { checkIn: "desc" },
      }),
      tx.incubationAttachment.findMany({
        where: {
          programId,
          ...(member
            ? member.isLead
              ? { teamId: member.teamId }
              : { uploadedBy: actor.id }
            : {}),
        },
        select: { id: true, name: true, teamId: true, size: true },
      }),
      tx.incubationAudit.findMany({
        where: {
          programId,
          ...(member
            ? {
                OR: [
                  { actorId: actor.id },
                  {
                    entityId: {
                      in: (
                        await tx.incubationRecord.findMany({
                          where: {
                            programId,
                            teamId: member.teamId,
                            ...(!member.isLead ? { enteredBy: actor.id } : {}),
                          },
                          select: { id: true },
                        })
                      ).map((r) => r.id),
                    },
                  },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        // The screen shows recent history; exports ask for all of it.
        ...(options.fullHistory ? {} : { take: 500 }),
      }),
      manager
        ? tx.batchStudent.findMany({
            where: {
              courseId: actor.courseId,
              batchName: { in: program.batchNames as string[] },
            },
            select: { id: true, name: true, roll: true, batchName: true },
            orderBy: [{ batchName: "asc" }, { roll: "asc" }],
          })
        : Promise.resolve([]),
      manager
        ? tx.user.findMany({
            where: {
              courseId: actor.courseId,
              role: { in: ["teacher", "admin"] },
              deletedAt: null,
            },
            select: { id: true, displayName: true },
          })
        : Promise.resolve([]),
    ]);
    const batches = manager
      ? await programBatches(tx, actor.courseId)
      : [];
    const transferTeams = await tx.incubationTeam.findMany({
      where: { programId, active: true },
      select: { id: true, name: true },
    });
    const fieldCorrections = await tx.incubationFieldCorrection.findMany({
      where: {
        programId,
        ...(member
          ? member.isLead
            ? { session: { teamId: member.teamId } }
            : { requestedBy: actor.id }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    const reportEntries = records.map((r) =>
      member && r.targetTeamId === member.teamId && r.kind === "transfer"
        ? { ...r, teamId: member.teamId, targetTeamId: null, kind: "purchase" }
        : r,
    );
    // A broken ledger (e.g. after a sprint edit) must not lock everyone out of the
    // program: show the problem as a banner so staff can open the sheet and fix it.
    let ledgerError: string | null = null;
    const computed = await ledger(tx, programId).catch((e: unknown) => {
      ledgerError = e instanceof Error ? e.message : String(e);
      return { stocks: {}, reserved: {}, summaries: [] } as unknown as Awaited<
        ReturnType<typeof ledger>
      >;
    });
    const monitor = issuesFor(
      buildMonitor({
        today: todayDhaka(),
        program: { ...program, settings: settingsSchema.parse(program.settings) },
        teams,
        sprints,
        records,
        sessions: fields,
        pendingCorrections: corrections.filter((c) => c.status === "pending").length,
        pendingFieldCorrections: fieldCorrections.filter((c) => c.status === "pending").length,
      }),
      {
        staff: !member,
        teamId: member?.teamId,
        isLead: member?.isLead,
        userId: actor.id,
      },
    );
    const permittedProducts = new Set(
      member
        ? records
            .flatMap(
              (r) => (r.data as EntryData).lines?.map((l) => l.productId) || [],
            )
            .concat(
              Object.keys(computed.stocks)
                .filter((k) => k.startsWith(member.teamId + "|"))
                .map((k) => k.split("|")[1]),
            )
        : [],
    );
    const permittedCategories = new Set(
      member
        ? [
            ...sprints.map((s) => s.categoryId),
            ...catalog
              .filter((c) => permittedProducts.has(c.id))
              .map((c) => c.parentId),
          ]
        : [],
    );
    return {
      programs: safePrograms,
      program: {
        ...(member
          ? {
              id: program.id,
              competitionId: program.competitionId,
              name: program.name,
              description: program.description,
              startDate: program.startDate,
              endDate: program.endDate,
              status: program.status,
              batchNames: [member.batchName],
              settings: settingsSchema.parse(program.settings),
            }
          : program),
        publicTokenHash: undefined,
        publicEnabled: !!program.publicTokenHash,
      },
      member,
      manager,
      supervisor,
      monitor,
      results: await tx.incubationResult.findFirst({
        where: { programId, withdrawnAt: null },
        orderBy: { publishedAt: "desc" },
        select: { id: true, metric: true, snapshot: true, note: true, publishedAt: true, publishedByName: true },
      }),
      batches,
      teams,
      transferTeams: member && !member.isLead ? [] : transferTeams,
      catalog: member
        ? catalog.filter(
            (c) =>
              (member.isLead &&
                !settingsSchema.parse(program.settings).enforceCategory) ||
              c.kind === "area" ||
              (c.kind === "category"
                ? permittedCategories.has(c.id)
                : permittedProducts.has(c.id) ||
                  permittedCategories.has(c.parentId)),
          )
        : catalog,
      catalogUsage: manager ? await catalogUsage(tx, programId) : {},
      sprints,
      records,
      reportEntries,
      corrections,
      fieldCorrections,
      fields,
      attachments,
      history,
      roster,
      staff,
      groupTemplates: manager
        ? await tx.competitionGroup.findMany({
            where: {
              courseId: actor.courseId,
              batchName: { in: program.batchNames as string[] },
            },
            select: {
              id: true,
              groupName: true,
              batchName: true,
              members: true,
            },
            orderBy: { groupName: "asc" },
          })
        : [],
      ledger: member
        ? {
            reserved: Object.fromEntries(
              Object.entries(computed.reserved).filter(([k]) =>
                k.startsWith(`${member.teamId}|`),
              ),
            ),
            stocks: Object.fromEntries(
              Object.entries(computed.stocks).filter(([k]) =>
                k.startsWith(`${member.teamId}|`),
              ),
            ),
            summaries: computed.summaries.filter(
              (s) => s.teamId === member.teamId,
            ),
          }
        : computed,
      ledgerError,
      actor: { id: actor.id, name: actor.displayName, role: actor.role },
      state: incubationState(program),
      capabilities: {
        manage: manager,
        finance: !!member?.isLead,
        teamPeople: !!member?.isLead,
      },
    };
  });
}

export async function command(actor: Actor, input: unknown) {
  const body = z
    .object({
      action: text,
      programId: id.optional(),
      payload: z.record(z.string(), z.unknown()),
    })
    .parse(input);
  return featureTx(actor, async (tx) => {
    const p = body.payload,
      manager = isManager(actor);
    if (body.action === "program") {
      insist(manager, "Only staff can create or change programs.", 403);
      const values = z
        .object({
          name: text,
          description: z.string().max(5000),
          startDate: day,
          endDate: day.nullable(),
          batchNames: z.array(text).min(1),
          staffIds: z.array(id),
          settings: settingsSchema,
          status: z.enum(PROGRAM_STATUSES),
        })
        .parse(p);
      insist(
        !values.endDate || values.endDate >= values.startDate,
        "The end date must be after the start date.",
      );
      const known = await tx.batchStudent.findMany({
        where: {
          courseId: actor.courseId,
          batchName: { in: values.batchNames },
        },
        select: { batchName: true },
        distinct: ["batchName"],
      });
      insist(
        values.batchNames.every((n) => known.some((b) => b.batchName === n)),
        "Select existing batches.",
      );
      const staff = await tx.user.count({
        where: {
          id: { in: values.staffIds },
          courseId: actor.courseId,
          role: { in: ["teacher", "admin"] },
          deletedAt: null,
        },
      });
      insist(
        staff === new Set(values.staffIds).size,
        "Select valid teachers or admins from this course.",
      );
      const before = body.programId
        ? (await accessProgram(tx, actor, body.programId, true)).program
        : null;
      const reason = String(p.reason || "").trim();
      if (!before)
        insist(
          values.status === "draft" || values.status === "active",
          "Create a new program as Draft or Active.",
        );
      if (before) {
        insist(
          !isProgramLocked(before.status) || values.status !== before.status,
          lockedMessage(before.status),
          409,
        );
        const transitionError = checkTransition(before.status, values.status, reason);
        insist(!transitionError, transitionError ?? "");
        if (before.status === "active" && values.status === "draft") {
          const used = await tx.incubationRecord.count({ where: { programId: before.id } });
          insist(
            used === 0,
            "A program with entries cannot go back to Draft. Use 'Closing' or 'Cancelled' instead.",
          );
        }
      }
      if (
        before &&
        !isProgramLocked(before.status) &&
        (values.startDate !== before.startDate || values.endDate !== before.endDate)
      ) {
        // New dates must still contain every entry and sprint, or they could never be corrected.
        const outside = {
          OR: [
            { date: { lt: values.startDate } },
            ...(values.endDate ? [{ date: { gt: values.endDate } }] : []),
          ],
        };
        const [records, sprints] = await Promise.all([
          tx.incubationRecord.count({
            where: { programId: before.id, status: { in: ["posted", "pending", "transfer_pending"] }, ...outside },
          }),
          tx.incubationSprint.count({
            where: {
              programId: before.id,
              OR: [
                { startDate: { lt: values.startDate } },
                ...(values.endDate ? [{ endDate: { gt: values.endDate } }] : []),
              ],
            },
          }),
        ]);
        insist(
          records === 0 && sprints === 0,
          `These dates would leave ${records} entr${records === 1 ? "y" : "ies"} and ${sprints} sprint(s) outside the program. Choose dates that include them, or correct those first.`,
        );
      }
      if (before && values.status === "closed" && before.status !== "closed") {
        const [pendingRecords, pendingCorrections, pendingField, openSessions] = await Promise.all([
          tx.incubationRecord.count({ where: { programId: before.id, status: { in: ["pending", "transfer_pending"] } } }),
          tx.incubationCorrection.count({ where: { programId: before.id, status: "pending" } }),
          tx.incubationFieldCorrection.count({ where: { programId: before.id, status: "pending" } }),
          tx.incubationFieldSession.count({ where: { programId: before.id, checkOut: null } }),
        ]);
        const waiting = pendingRecords + pendingCorrections + pendingField + openSessions;
        insist(
          waiting === 0 || String(p.reason || "").trim().length >= 3,
          `${waiting} item(s) still need action (pending approvals, correction requests or open field sessions). Resolve them, or enter a reason to close anyway.`,
        );
        const balances = await ledger(tx, before.id);
        const unresolved = balances.summaries.some(
          (s) =>
            s.principalOutstanding !== 0 ||
            s.variance !== 0 ||
            s.stockValue !== 0 ||
            (s.cashDifference !== null && s.cashDifference !== 0),
        );
        insist(
          !unresolved || String(p.reason || "").trim().length >= 3,
          "Stock, principal or cash is not fully settled. Enter a reason to close anyway.",
        );
      }
      const result = before
        ? await tx.incubationProgram.update({
            where: { id: before.id },
            // Between two locked states (e.g. closed → archived) only the status moves.
            data:
              isProgramLocked(before.status) && isProgramLocked(values.status)
                ? { status: values.status }
                : { ...values, settings: json(values.settings) },
          })
        : await tx.incubationProgram.create({
            data: {
              ...values,
              courseId: actor.courseId,
              createdBy: actor.id,
              settings: json(values.settings),
              competitionId: (
                await tx.competition.create({
                  data: {
                    courseId: actor.courseId,
                    kind: "business_incubation",
                    title: values.name,
                    description: values.description,
                    batchName: null,
                    schema: [],
                    isActive: values.status === "active",
                    startDate: new Date(values.startDate + "T00:00:00+06:00"),
                    endDate: values.endDate
                      ? new Date(values.endDate + "T23:59:59+06:00")
                      : null,
                  },
                })
              ).id,
            },
          });
      await tx.competition.update({
        where: { id: result.competitionId },
        data: {
          title: result.name,
          description: result.description,
          isActive: result.status === "active",
          startDate: new Date(result.startDate + "T00:00:00+06:00"),
          endDate: result.endDate
            ? new Date(result.endDate + "T23:59:59+06:00")
            : null,
        },
      });
      await audit(
        tx,
        actor,
        result.id,
        !before
          ? "program.created"
          : before.status !== result.status
            ? `program.status.${before.status}>${result.status}`
            : "program.updated",
        result.id,
        before,
        result,
        reason,
      );
      return { id: result.id, competitionId: result.competitionId };
    }
    insist(body.programId, "Select a program.");
    const { program, member } = await accessProgram(
      tx,
      actor,
      body.programId,
      true,
    );
    if (body.action === "delete_program") {
      insist(manager, "Only staff can delete a program.", 403);
      const v = z
        .object({ confirmName: z.string(), reason: z.string().trim().min(3).max(2000) })
        .parse(p);
      insist(
        v.confirmName.trim() === program.name.trim(),
        "Type the program name exactly to confirm deletion.",
      );
      // Close open field sessions first: a session in a hidden program could never be
      // checked out and would block the student's next check-in anywhere.
      const open = await tx.incubationFieldSession.findMany({
        where: { programId: program.id, checkOut: null },
      });
      for (const session of open) {
        await tx.incubationFieldSession.update({
          where: { id: session.id },
          data: { checkOut: new Date(), endAreaId: session.startAreaId, version: { increment: 1 } },
        });
        await endTracks(tx, { incubationSessionId: session.id }, "program_deleted");
        await audit(tx, actor, program.id, "field.force_checkout", session.id, session, null, "Program deleted");
      }
      // Soft delete: hidden everywhere, records and audit history are kept.
      const deleted = await tx.incubationProgram.update({
        where: { id: program.id },
        data: {
          deletedAt: new Date(),
          deletedBy: actor.id,
          deleteReason: v.reason,
          publicTokenHash: null,
        },
      });
      await tx.competition.update({
        where: { id: program.competitionId },
        data: { isActive: false },
      });
      await audit(tx, actor, program.id, "program.deleted", program.id, program, deleted, v.reason);
      return { ok: true };
    }
    // After the end date (or before the start) students can no longer add or change anything;
    // staff keep full control until the program is closed.
    if (actor.role === "student")
      insist(
        // After the end date students can still add or fix entries dated within the
        // program until staff close it (e.g. the last evening's sales next morning).
        acceptsStudentEntries(program) ||
          !["record", "correct", "accept_transfer"].includes(body.action),
        "Entries for this program are closed. Contact your teacher if something needs to change.",
        409,
      );
    // Results are a frozen read of final figures, so they may be published after closing.
    const resultsAction = ["publish_results", "withdraw_results"].includes(body.action);
    insist(
      !isProgramLocked(program.status) ||
        (resultsAction && program.status === "closed") ||
        // A public link can always be switched off.
        (body.action === "share" && p.enabled === false),
      lockedMessage(program.status),
      409,
    );
    const pid = program.id;
    if (["team", "sprint", "share", ...CATALOG_ACTIONS].includes(body.action))
      insist(manager, "Staff permission is required.", 403);
    if (CATALOG_ACTIONS.includes(body.action))
      return catalogCommand(
        {
          tx,
          actor,
          pid,
          audit: (action, entityId, before, after, reason) =>
            audit(tx, actor, pid, action, entityId, before, after, reason),
          recompute: () => ledger(tx, pid),
        },
        body.action,
        p,
      );
    if (body.action === "team") {
      const v = z
        .object({
          id: id.optional(),
          name: text,
          studentIds: z.array(id).min(1).max(500),
          leadId: id,
          active: z.boolean().default(true),
        })
        .parse(p);
      const students = await tx.batchStudent.findMany({
        where: {
          id: { in: v.studentIds },
          courseId: actor.courseId,
          batchName: { in: program.batchNames as string[] },
        },
        select: { id: true, name: true, roll: true, batchName: true },
      });
      insist(
        students.length === new Set(v.studentIds).size &&
          students.some((s) => s.id === v.leadId),
        "Select valid members and choose the lead from them.",
      );
      insist(
        new Set(students.map((s) => s.batchName)).size === 1,
        "All members of a team must be from the same batch.",
      );
      const before = v.id
        ? await tx.incubationTeam.findFirst({
            where: { id: v.id, programId: pid },
            include: { members: true },
          })
        : null;
      insist(!v.id || before, "Team not found.");
      // An open field session only matters for a member who is being removed (they
      // could never check out) or when the whole team is switched off. Renaming,
      // adding members or changing the lead is safe while someone is in the field.
      if (before) {
        const open = await tx.incubationFieldSession.findMany({
          where: { teamId: before.id, checkOut: null },
          select: { userId: true, userName: true },
        });
        if (open.length) {
          insist(
            v.active || !before.active,
            `Field sessions still open: ${open.map((s) => s.userName).join(", ")}. End the open field sessions before deactivating the team.`,
          );
          const removed = before.members.filter(
            (m) => !v.studentIds.includes(m.studentId),
          );
          if (removed.length) {
            const users = await tx.user.findMany({
              where: { id: { in: open.map((s) => s.userId) } },
              select: { id: true, studentBatchName: true, studentRoll: true },
            });
            const blocked = removed.filter((m) =>
              users.some(
                (u) => u.studentBatchName === m.batchName && u.studentRoll === m.roll,
              ),
            );
            insist(
              !blocked.length,
              `Field sessions still open: ${blocked.map((m) => m.name).join(", ")}. End the open field sessions before removing these members.`,
            );
          }
        }
      }
      const conflicts = await tx.incubationMember.count({
        where: {
          programId: pid,
          studentId: { in: v.studentIds },
          ...(v.id ? { teamId: { not: v.id } } : {}),
        },
      });
      insist(
        !conflicts,
        "A student cannot be in more than one team in the same program.",
        409,
      );
      if (before?.active && !v.active) {
        const own = (await ledger(tx, pid)).summaries.find((x) => x.teamId === before.id);
        insist(
          !own || (own.stockValue === 0 && own.cash === 0 && own.principalOutstanding === 0),
          "This team still holds stock, cash or principal. Settle its accounts before deactivating it.",
          409,
        );
      }
      if (before && before.batchName !== students[0].batchName)
        insist(
          !(await tx.incubationRecord.count({ where: { teamId: before.id } })),
          "A team with transactions cannot change batch; create a new team instead.",
        );
      const team = before
        ? await tx.incubationTeam.update({
            where: { id: before.id },
            data: {
              name: v.name,
              active: v.active,
              batchName: students[0].batchName,
            },
          })
        : await tx.incubationTeam.create({
            data: {
              name: v.name,
              active: v.active,
              batchName: students[0].batchName,
              programId: pid,
              courseId: actor.courseId,
            },
          });
      // Keep existing member rows (and their ids); only add/remove the difference.
      // Leads are cleared first so the one-lead-per-team index never sees two.
      const keep = new Set(students.map((s) => s.id));
      const existingIds = new Set((before?.members ?? []).map((m) => m.studentId));
      await tx.incubationMember.updateMany({
        where: { teamId: team.id, isLead: true },
        data: { isLead: false },
      });
      await tx.incubationMember.deleteMany({
        where: { teamId: team.id, studentId: { notIn: [...keep] } },
      });
      for (const s of students.filter((x) => existingIds.has(x.id)))
        await tx.incubationMember.updateMany({
          where: { teamId: team.id, studentId: s.id },
          data: { name: s.name, roll: s.roll, batchName: s.batchName },
        });
      await tx.incubationMember.createMany({
        data: students
          .filter((s) => !existingIds.has(s.id))
          .map((s) => ({
            courseId: actor.courseId,
            programId: pid,
            teamId: team.id,
            studentId: s.id,
            name: s.name,
            roll: s.roll,
            batchName: s.batchName,
            isLead: false,
          })),
      });
      await tx.incubationMember.updateMany({
        where: { teamId: team.id, studentId: v.leadId },
        data: { isLead: true },
      });
      await audit(tx, actor, pid, "team.saved", team.id, before, {
        ...team,
        members: students,
        leadId: v.leadId,
      });
      return team;
    }
    if (body.action === "sprint") {
      const v = z
        .object({
          id: id.optional(),
          teamId: id,
          categoryId: id,
          startDate: day,
          endDate: day,
        })
        .parse(p);
      insist(
        v.endDate >= v.startDate &&
          v.startDate >= program.startDate &&
          (!program.endDate || v.endDate <= program.endDate),
        "The sprint dates are not valid.",
      );
      insist(
        await tx.incubationTeam.findFirst({
          where: { id: v.teamId, programId: pid },
        }),
        "Team not found.",
      );
      insist(
        await tx.incubationCatalog.findFirst({
          where: {
            id: v.categoryId,
            programId: pid,
            kind: "category",
          },
        }),
        "Category not found.",
      );
      insist(
        !(await tx.incubationSprint.findFirst({
          where: {
            programId: pid,
            teamId: v.teamId,
            startDate: { lte: v.endDate },
            endDate: { gte: v.startDate },
            ...(v.id ? { id: { not: v.id } } : {}),
          },
        })),
        "This team's sprints overlap.",
      );
      const before = v.id
        ? await tx.incubationSprint.findFirst({
            where: { id: v.id, programId: pid },
          })
        : null;
      insist(!v.id || before, "Sprint not found.");
      const { id: unused, ...data } = v;
      const item = before
        ? await tx.incubationSprint.update({ where: { id: before.id }, data })
        : await tx.incubationSprint.create({
            data: { ...data, courseId: actor.courseId, programId: pid },
          });
      // Sprint dates decide which purchases count as sprint stock, so re-check
      // every posted entry before the change is saved.
      await ledger(tx, pid);
      await audit(tx, actor, pid, "sprint.saved", item.id, before, item);
      return item;
    }
    if (resultsAction) {
      insist(manager, "Only staff can publish results.", 403);
      const v = z.object({ note: z.string().trim().max(1000).default("") }).parse(p);
      const current = await tx.incubationResult.findFirst({
        where: { programId: pid, withdrawnAt: null },
        orderBy: { publishedAt: "desc" },
      });
      if (current)
        await tx.incubationResult.update({
          where: { id: current.id },
          data: { withdrawnAt: new Date() },
        });
      if (body.action === "withdraw_results") {
        insist(current, "There are no published results.", 404);
        await audit(tx, actor, pid, "results.withdrawn", current.id, current, null, v.note);
        return { ok: true };
      }
      const [teams, records, products, sprints] = await Promise.all([
        tx.incubationTeam.findMany({
          where: { programId: pid },
          select: { id: true, name: true, batchName: true, active: true },
        }),
        tx.incubationRecord.findMany({ where: { programId: pid, status: "posted" } }),
        tx.incubationCatalog.findMany({ where: { programId: pid, kind: "product" } }),
        stockWindows(tx, pid),
      ]);
      const report = buildReport(
        records.map((r) => ({ ...r, data: r.data as EntryData })),
        products,
        teams,
        {},
        sprints,
      );
      const ranking = rankTeams(
        report.summaries
          .filter((s) => teams.find((t) => t.id === s.teamId)?.active || s.revenue !== 0)
          .map((s) => ({
            teamId: s.teamId,
            teamName: s.teamName,
            revenue: s.revenue,
            netProfit: s.netProfit,
            grossProfit: s.grossProfit,
          })),
      );
      insist(ranking.length, "There are no teams to rank.");
      const snapshot = { metric: RESULT_METRIC, asOf: todayDhaka(), ranking };
      const result = await tx.incubationResult.create({
        data: {
          courseId: actor.courseId,
          programId: pid,
          metric: RESULT_METRIC,
          snapshot: json(snapshot),
          note: v.note,
          publishedBy: actor.id,
          publishedByName: actor.displayName,
        },
      });
      await audit(tx, actor, pid, "results.published", result.id, current, snapshot, v.note);
      return { id: result.id };
    }
    if (body.action === "share") {
      const enable = z.boolean().parse(p.enabled),
        token = enable ? randomBytes(32).toString("hex") : null;
      await tx.incubationProgram.update({
        where: { id: pid },
        data: {
          publicTokenHash: token
            ? createHash("sha256").update(token).digest("hex")
            : null,
        },
      });
      await audit(
        tx,
        actor,
        pid,
        enable ? "report.published" : "report.revoked",
        pid,
        null,
        { enabled: enable },
      );
      return { token };
    }
    if (body.action === "record") {
      insist(
        actor.role !== "student" || acceptsStudentEntries(program),
        "The program must be running to accept entries.",
      );
      const v = z
        .object({
          teamId: id,
          targetTeamId: id.nullable().optional(),
          kind: z.enum([
            "purchase",
            "sale",
            "supplier_return",
            "transfer",
            "customer_refund",
            "damage",
            "expense",
            "fund",
            "repayment",
            "cash_count",
            "fgd",
            "insight",
          ]),
          date: day,
          data: entryDataSchema,
          requestKey: id,
        })
        .parse(p);
      financialAccess(actor, member, v.teamId, v.kind);
      const hash = createHash("sha256").update(JSON.stringify(v)).digest("hex");
      const prior = await tx.incubationRecord.findUnique({
        where: {
          programId_enteredBy_requestKey: {
            programId: pid,
            enteredBy: actor.id,
            requestKey: v.requestKey,
          },
        },
      });
      if (prior) {
        insist(
          prior.requestHash === hash,
          "This request was already used with different data.",
          409,
        );
        return prior;
      }
      const assigned = await tx.incubationSprint.findFirst({
        where: {
          programId: pid,
          teamId: v.teamId,
          startDate: { lte: v.date },
          endDate: { gte: v.date },
        },
      });
      v.targetTeamId = v.kind === "transfer" ? v.targetTeamId || null : null;
      const d = await validateData(tx, program, {
        ...v,
        targetTeamId: v.targetTeamId || null,
        id: "new",
        data: json({
          ...v.data,
          ...(["fgd", "insight"].includes(v.kind)
            ? { categoryId: assigned?.categoryId }
            : {}),
        }),
      });
      // Entries post straight away (no teacher approval). A student entry dated
      // before yesterday only needs a written reason; the ledger check below
      // still refuses anything that would break stock or cash.
      if (
        actor.role === "student" &&
        FINANCIAL_KINDS.includes(v.kind) &&
        isLate(v.date)
      )
        insist(
          (d.reason || "").trim().length >= 3,
          "Enter a reason for submitting an earlier date.",
        );
      const record = await tx.incubationRecord.create({
        data: {
          ...v,
          data: json(d),
          courseId: actor.courseId,
          programId: pid,
          enteredBy: actor.id,
          enteredByName: actor.displayName,
          requestHash: hash,
          status: v.kind === "transfer" ? "transfer_pending" : "posted",
        },
      });
      await ledger(tx, pid);
      await audit(tx, actor, pid, "record.created", record.id, null, record);
      return record;
    }
    if (body.action === "review_late" || body.action === "accept_transfer") {
      const v = z
        .object({
          recordId: id,
          approve: z.boolean(),
          reason: text,
          // Older clients could attach the receiver's own proof; still accepted.
          voucherId: id.optional(),
          receiverConfirmed: z.boolean().optional(),
        })
        .parse(p);
      const r = await tx.incubationRecord.findFirst({
        where: { id: v.recordId, programId: pid },
      });
      insist(r, "Record not found.", 404);
      if (body.action === "review_late") {
        insist(
          actor.role !== "student" && isSupervisor(actor),
          "Teacher or admin permission is required.",
          403,
        );
        insist(
          r.status === "pending",
          "This request has already been reviewed.",
          409,
        );
      } else {
        insist(
          r.status === "transfer_pending",
          "This transfer has already been reviewed.",
          409,
        );
        insist(
          manager || (member?.isLead && member.teamId === r.targetTeamId),
          "Only the receiving team lead can accept this.",
          403,
        );
        insist(
          !v.approve || v.receiverConfirmed === true,
          "Tick the box confirming that you received all the products before accepting.",
        );
        insist(
          v.approve || v.reason.trim().length >= 3,
          "Enter a reason for declining this transfer.",
        );
        // Proof is optional between teams; if one is attached it must belong here.
        if (v.approve && v.voucherId)
          insist(
            await tx.incubationAttachment.findFirst({
              where: {
                id: v.voucherId,
                programId: pid,
                OR: [{ teamId: r.targetTeamId }, { teamId: null }],
              },
            }),
            "Select a valid voucher for this team.",
          );
      }
      if (v.approve) await validateData(tx, program, r);
      const changed = await tx.incubationRecord.update({
        where: { id: r.id },
        data: {
          status: v.approve
            ? body.action === "review_late" && r.kind === "transfer"
              ? "transfer_pending"
              : "posted"
            : "rejected",
          reviewedBy: actor.id,
          data: json({
            ...(r.data as object),
            // Never replace the sender's voucher; only fill one in for older transfers.
            ...(v.voucherId && !(r.data as EntryData).voucherId
              ? { voucherId: v.voucherId }
              : {}),
            ...(body.action === "accept_transfer" && v.approve
              ? { receiverConfirmed: true }
              : {}),
          }),
        },
      });
      if (changed.status === "posted" || changed.status === "transfer_pending")
        await ledger(tx, pid);
      await audit(tx, actor, pid, body.action, r.id, r, changed, v.reason);
      return changed;
    }
    if (body.action === "correct") {
      const v = z
        .object({
          recordId: id,
          version: z.number().int().positive(),
          date: day,
          data: entryDataSchema,
          reason: z.string().trim().max(500).default(""),
          void: z.boolean().default(false),
        })
        .parse(p);
      const r = await tx.incubationRecord.findFirst({
        where: { id: v.recordId, programId: pid, status: "posted" },
      });
      insist(r, "Active record not found.", 404);
      // FGD / market insight entries carry no money or stock, so their author
      // (or staff) edits them directly — no correction request or approval.
      const financial = FINANCIAL_KINDS.includes(r.kind as RecordKind);
      insist(
        !financial || v.reason.length > 0,
        "Explain why the correction is needed.",
      );
      insist(
        r.version === v.version,
        "This record has changed. Refresh and try again.",
        409,
      );
      financialAccess(actor, member, r.teamId, r.kind);
      if (
        actor.role === "student" &&
        !FINANCIAL_KINDS.includes(r.kind as RecordKind)
      )
        insist(
          r.enteredBy === actor.id,
          "You can only correct your own entries.",
          403,
        );
      const proposed = {
        date: v.date,
        data: v.data,
        status: v.void ? "void" : "posted",
      };
      await validateData(tx, program, {
        ...r,
        date: v.date,
        data: json(v.data),
      });
      if (manager || !financial) {
        const changed = await tx.incubationRecord.update({
          where: { id: r.id },
          data: {
            date: v.date,
            data: json(v.data),
            status: proposed.status,
            version: { increment: 1 },
          },
        });
        await ledger(tx, pid);
        await audit(
          tx,
          actor,
          pid,
          manager ? "record.admin_corrected" : "record.edited",
          r.id,
          r,
          changed,
          v.reason || "Edited",
        );
        return changed;
      }
      // A correction request may only change the products already on the entry
      // (quantity, price, cash, or drop a line) — never add a different product.
      const original = new Set(
        ((r.data as EntryData).lines || []).map((l) => l.productId),
      );
      insist(
        (v.data.lines || []).every((l) => original.has(l.productId)),
        "A correction can only change products already in this entry. To add a new product, submit a new entry.",
      );
      insist(
        !(await tx.incubationCorrection.findFirst({
          where: { recordId: r.id, status: "pending" },
        })),
        "A correction request for this record is already pending.",
        409,
      );
      const request = await tx.incubationCorrection.create({
        data: {
          courseId: actor.courseId,
          programId: pid,
          recordId: r.id,
          expectedVersion: r.version,
          before: json(r),
          proposed: json(proposed),
          reason: v.reason,
          requestedBy: actor.id,
          requestedByName: actor.displayName,
        },
      });
      await audit(
        tx,
        actor,
        pid,
        "correction.requested",
        r.id,
        r,
        proposed,
        v.reason,
      );
      return request;
    }
    if (body.action === "sheet_save") {
      insist(manager, "Only staff can edit sheets.", 403);
      return sheetSave(
        {
          tx,
          actor,
          program,
          entrySchema: entryDataSchema,
          validate: (r) => validateData(tx, program, r),
          recompute: () => ledger(tx, pid),
          audit: (action, entityId, before, after, reason) =>
            audit(tx, actor, pid, action, entityId, before, after, reason),
          json,
        },
        p,
      );
    }
    if (body.action === "bulk_correct") {
      insist(manager, "Only staff can edit sheets.", 403);
      const v = z
        .object({
          reason: z.string().trim().min(3).max(2000),
          changes: z
            .array(
              z.object({
                recordId: id,
                version: z.number().int().positive(),
                date: day,
                data: entryDataSchema,
              }),
            )
            .min(1)
            .max(200),
        })
        .parse(p);
      insist(
        new Set(v.changes.map((c) => c.recordId)).size === v.changes.length,
        "The same record was sent more than once.",
      );
      for (const c of v.changes) {
        const old = await tx.incubationRecord.findFirst({
          where: { id: c.recordId, programId: pid, status: "posted" },
        });
        insist(
          old && old.version === c.version,
          "Some records have changed since you opened the sheet; refresh it.",
          409,
        );
        await validateData(tx, program, { ...old, date: c.date, data: c.data });
        const changed = await tx.incubationRecord.update({
          where: { id: old.id },
          data: { date: c.date, data: json(c.data), version: { increment: 1 } },
        });
        await audit(
          tx,
          actor,
          pid,
          "record.sheet_corrected",
          old.id,
          old,
          changed,
          v.reason,
        );
      }
      await ledger(tx, pid);
      return { updated: v.changes.length };
    }
    if (body.action === "review_correction") {
      insist(
        actor.role !== "student" && isSupervisor(actor),
        "Teacher or admin permission is required.",
        403,
      );
      const v = z.object({ id, approve: z.boolean(), reason: text }).parse(p);
      const req = await tx.incubationCorrection.findFirst({
        where: { id: v.id, programId: pid },
        include: { record: true },
      });
      insist(
        req && req.status === "pending",
        "This request has already been reviewed.",
        409,
      );
      if (v.approve) {
        insist(
          req.record.version === req.expectedVersion,
          "The original record has changed; reject this request and submit a new one.",
          409,
        );
        const proposed = req.proposed as unknown as {
          date: string;
          data: EntryData;
          status: string;
        };
        await validateData(tx, program, {
          ...req.record,
          date: proposed.date,
          data: json(proposed.data),
        });
        const changed = await tx.incubationRecord.update({
          where: { id: req.recordId },
          data: {
            date: proposed.date,
            data: json(proposed.data),
            status: proposed.status,
            version: { increment: 1 },
          },
        });
        try {
          await ledger(tx, pid);
        } catch (raw) {
          // Say so when the entry that goes short is a later one, not this one.
          const e = explainStockError(raw, [req.recordId]);
          if (e instanceof IncubationError && e.details?.code === "stock_short")
            throw new IncubationError(
              `Approving this correction would break stock: ${e.message}`,
              e.status,
              { ...e.details, context: "correction" },
            );
          throw e;
        }
        await audit(
          tx,
          actor,
          pid,
          "correction.applied",
          req.recordId,
          req.record,
          changed,
          req.reason,
        );
      }
      if (!v.approve)
        await audit(tx, actor, pid, "correction.rejected", req.recordId, req.record, null, v.reason);
      return tx.incubationCorrection.update({
        where: { id: req.id },
        data: {
          status: v.approve ? "approved" : "rejected",
          reviewedBy: actor.id,
          reviewNote: v.reason,
          reviewedAt: new Date(),
        },
      });
    }
    throw new IncubationError("Unknown action.");
  });
}
