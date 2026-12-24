"use client";
import { numericOnly } from "./numeric";
import { useRouter } from "next/navigation";
import StudentWorkspace from "./StudentWorkspace";
import FilePicker from "./FilePicker";
import FgdLines, { cleanFgdLines } from "./FgdLines";
import Link from "next/link";
import { uploadForm } from "@/lib/uploads/client";
import { APP_DOWNLOAD_PAGE, asmApp, useAppTracking } from "@/lib/tracking/client";
import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
  type FormEvent,
  type ReactNode,
  type ReactElement,
} from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  Sprout,
  Plus,
  ArrowLeft,
  ArrowUpRight,
  Download,
  Settings2,
  Wallet,
  Package,
  ChartNoAxesCombined,
  MapPin,
  ClipboardCheck,
  BookOpen,
  History,
  Table2,
  Trash2,
  Pencil,
  Filter,
  RefreshCw,
  X,
  Check,
  FileText,
  Users,
  Send,
  Search,
  ExternalLink,
} from "lucide-react";
import {
  calculateLedger,
  isLate,
  stockShortfalls,
  STOCK_OUT_KINDS,
  KIND_LABELS,
  FINANCIAL_KINDS,
  todayDhaka,
  lineTotal,
  type EntryData,
  type RecordKind,
  type Product,
} from "@/lib/incubation/domain";
import { buildReport, type ReportFilters } from "@/lib/incubation/report";
import {
  allowedTransitions,
  isProgramLocked,
  STATUS_LABELS,
  transitionNeedsReason,
} from "@/lib/incubation/lifecycle";
import "./incubation.css";
import "./incubation-glass.css";
import RecordSnapshot from "./RecordSnapshot";
import DataSheetManager from "./DataSheetManager";
import MonitorPanel from "./MonitorPanel";
import ResultsCard from "./ResultsCard";
import { rankTeams } from "@/lib/incubation/results";
import NotificationBell from "./NotificationBell";
import { groupProducts, productLabel, selectableProducts } from "@/lib/incubation/catalog";
import ErrorText from "./ErrorText";
import {
  FieldCorrectionEditor,
  FieldCorrectionReviews,
} from "./FieldCorrections";

type Row = Record<string, any>;
type Editor = {
  type:
    | "program"
    | "team"
    | "catalog"
    | "product"
    | "remove"
    | "sprint"
    | "record"
    | "correct"
    | "review";
  data: Row;
  original?: Row;
};
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 2,
  }).format((n || 0) / 100);
const stamp = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const label = (kind: string) => KIND_LABELS[kind as RecordKind] || kind;
const TRANSFER_STATUS: Record<string, string> = {
  transfer_pending: "Waiting for receiving team",
  posted: "Accepted",
  rejected: "Declined",
  pending: "Old late entry — waiting",
  void: "Void",
};
const blankProgram = () => ({
  name: "",
  description: "",
  startDate: todayDhaka(),
  endDate: "",
  batchNames: [],
  staffIds: [],
  status: "draft",
  settings: {
    sessions: [],
    sessionsRequired: false,
    segments: [],
    objections: [],
    fgdRequiredCount: 1,
    whyBoughtRequired: false,
    salesReminder: true,
    fgdEveryDays: null,
    sprintDays: "",
    enforceCategory: true,
    maxFieldHours: "",
    trackingMinutes: 5,
    retentionDays: 30,
    expenseTypes: [
      "Transportation",
      "Packaging & Bags",
      "Marketing & Print",
      "Other",
    ],
  },
});
function Field({ name, children }: { name: string; children: ReactNode }) {
  const nodes = Children.toArray(children);
  const single =
    nodes.length === 1 &&
    isValidElement(nodes[0]) &&
    typeof nodes[0].type === "string" &&
    ["input", "select", "textarea"].includes(nodes[0].type);
  if (!single)
    return (
      <div className="inc-field" role="group" aria-label={name}>
        <span>{name}</span>
        {children}
      </div>
    );
  const child = nodes[0] as ReactElement<{ "aria-label"?: string }>;
  return (
    <label className="inc-field">
      <span>{name}</span>
      {cloneElement(child, { "aria-label": child.props["aria-label"] || name })}
    </label>
  );
}
function Badge({ value }: { value: string }) {
  return (
    <span className={`inc-status ${value}`}>
      {(
        {
          posted: "Posted",
          pending: "Pending approval",
          transfer_pending: "Waiting for acceptance",
          approved: "Approved",
          rejected: "Rejected",
          void: "Void",
          active: "Active",
          draft: "Draft",
          closing: "Closing",
          closed: "Closed",
          archived: "Archived",
          cancelled: "Cancelled",
          scheduled: "Upcoming",
          running: "Running",
          ended: "Closing",
          auto_checkout: "Auto checkout",
        } as Row
      )[value] || value}
    </span>
  );
}
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="inc-empty">
      <Sprout size={36} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
function GridTable({
  columns,
  rows,
  pageSize = 25,
}: {
  columns: { title: string; render: (r: Row) => ReactNode }[];
  rows: Row[];
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / pageSize) - 1),
  );
  return (
    <>
      <div className="inc-table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={i}>{c.title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(current * pageSize, (current + 1) * pageSize)
              .map((r, i) => (
                <tr key={r.id || i}>
                  {columns.map((c, j) => (
                    <td key={j}>{c.render(r)}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
        {!rows.length && <Empty title="No data in this list yet" />}
      </div>
      <div className="inc-pager">
        <span>
          {rows.length} records • page {current + 1}/
          {Math.max(1, Math.ceil(rows.length / pageSize))}
        </span>
        <div className="inc-row">
          <button
            className="inc-btn"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </button>
          <button
            className="inc-btn"
            disabled={(current + 1) * pageSize >= rows.length}
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </>
  );
}
export default function IncubationApp({
  student = false,
  competitionId,
  create = false,
}: {
  student?: boolean;
  competitionId?: string;
  create?: boolean;
}) {
  const router = useRouter();
  const [createOpened, setCreateOpened] = useState(false);
  const [bundle, setBundle] = useState<Row | null>(null),
    [programId, setProgramId] = useState(""),
    [tab, setTab] = useState("overview"),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [editor, setEditor] = useState<Editor | null>(null),
    [showFinishedBatches, setShowFinishedBatches] = useState(false),
    [sheetOpen, setSheetOpen] = useState(false),
    backdropPress = useRef(false),
    [filters, setFilters] = useState<ReportFilters>({}),
    [sheet, setSheet] = useState("sale"),
    [search, setSearch] = useState(""),
    [share, setShare] = useState("");
  const [personId, setPersonId] = useState("");
  const [fieldForm, setFieldForm] = useState<Row>({
      areaId: "",
      steps: 0,
      carried: [],
      proofId: "",
    }),
    [positionHistory, setPositionHistory] = useState<Row[]>([]);
  // Inside the Android app the native service sends locations, even with the screen locked.
  const appTracking = useAppTracking();
  const load = useCallback(
    async (selected = programId) => {
      setError("");
      setLoading(true);
      try {
        const r = await fetch(
            `/api/incubation${selected ? `?programId=${encodeURIComponent(selected)}` : competitionId ? `?competitionId=${encodeURIComponent(competitionId)}` : ""}`,
            { cache: "no-store" },
          ),
          d = await r.json();
        if (!r.ok) throw Error(d.error);
        setBundle(d);
        if (d.program && d.program.id !== selected) setProgramId(d.program.id);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [programId, competitionId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (create && bundle?.manager && !createOpened) {
      setCreateOpened(true);
      setEditor({ type: "program", data: blankProgram() });
    }
  }, [create, bundle, createOpened]);
  const send = async (action: string, payload: Row, selected = programId) => {
    const r = await fetch("/api/incubation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        programId: selected || undefined,
        payload,
      }),
    });
    const d = await r.json();
    if (!r.ok) throw Object.assign(Error(d.error), { details: d.details });
    return d;
  };
  const act =async (action: string, payload: Row) => {
    setBusy(true);
    setError("");
    try {
      const r = await send(action, payload);
      if (action === "share")
        setShare(
          r.token ? `${location.origin}/incubation/report/${r.token}` : "",
        );
      setMessage("Changes saved.");
      await load();
      return r;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const choose = (id: string) => {
    setProgramId(id);
    setTab("overview");
    setFilters({});
    setShare("");
    setMessage("");
    setFieldForm({ areaId: "", steps: 0, carried: [], proofId: "" });
    setPersonId("");
    setPositionHistory([]);
  };
  const products = useMemo<Product[]>(
      () => bundle?.catalog?.filter((c: Row) => c.kind === "product") || [],
      [bundle?.catalog],
    ),
    categories =
      bundle?.catalog?.filter((c: Row) => c.kind === "category") || [],
    areas = bundle?.catalog?.filter((c: Row) => c.kind === "area") || [];
  const teamName = (id: string) =>
    bundle?.teams?.find((t: Row) => t.id === id)?.name || "Other team";
  // Two products can share a name (e.g. "Water Bottle" in two categories). Add the
  // category to such labels so the right one is picked and recognised.
  const duplicateLabels = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of products)
      seen.set(productLabel(p).toLowerCase(), (seen.get(productLabel(p).toLowerCase()) || 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }, [products]);
  const productOption = (p?: Row | null) => {
    if (!p) return "";
    const label = productLabel(p);
    return duplicateLabels.has(label.toLowerCase())
      ? `${label} — ${categories.find((c: Row) => c.id === p.parentId)?.name || "?"}`
      : label;
  };
  // Products a team still holds stock of stay selectable for selling/returning,
  // even a plain product that has since been given variants.
  const heldProductIds = (teamId?: string) =>
    teamId
      ? Object.entries<Row>(bundle?.ledger?.stocks || {})
          .filter(([k, v]) => k.startsWith(teamId + "|") && v.quantity > 0)
          .map(([k]) => k.split("|")[1])
      : [];
  const productName = (id: string) =>
    productOption(products.find((p: Row) => p.id === id)) || id;
  const productGroups = useMemo(() => groupProducts(products as Row[] as (Row & { id: string; name: string })[]), [products]);
  const openProduct = (g?: (typeof productGroups)[number]) => {
    const head = g ? g.base || g.rows[0] : null;
    setError("");
    setEditor({
      type: "product",
      data: {
        id: head?.id,
        baseId: g?.base?.id,
        allIds: g ? g.rows.map((r: Row) => r.id) : [],
        name: g?.name || "",
        parentId: g?.categoryId || "",
        unit: head?.unit || "piece",
        variants: (g?.variants || []).map((v: Row) => ({ id: v.id, variant: v.variant, unit: v.unit })),
        removed: [],
        newVariant: "",
        newUnit: "",
      },
    });
  };
  const openRemove = (c: Row, g?: (typeof productGroups)[number]) => {
    const usage = bundle?.catalogUsage || {};
    const ids: string[] = g ? g.rows.map((r: Row) => r.id) : [c.id];
    const used = ids.reduce((n, x) => n + (usage[x] || 0), 0);
    const productCount =
      c.kind === "category" ? products.filter((p: Row) => p.parentId === c.id).length : 0;
    setError("");
    setEditor({
      type: "remove",
      data: {
        id: c.id,
        kind: c.kind,
        whole: !!g,
        ids,
        parentId: c.parentId,
        label: g ? g.name : c.kind === "product" ? productLabel(c) : c.name,
        variantCount: g ? g.variants.length : 0,
        used,
        productCount,
        needsTarget: used > 0 || productCount > 0,
        targetId: "",
      },
    });
  };
  const { report, reportError } = useMemo(() => {
    try {
      return {
        report: bundle?.records
          ? buildReport(
              bundle.reportEntries || bundle.records,
              products,
              bundle.teams,
              filters,
              bundle.sprints || [],
            )
          : null,
        reportError: "",
      };
    } catch (e) {
      return { report: null, reportError: (e as Error).message };
    }
  }, [bundle, filters, products]);
  const liveRanking = useMemo(() => {
    if (!bundle?.manager || !bundle?.records || bundle?.member) return [];
    try {
      const full = buildReport(bundle.records, products, bundle.teams, {}, bundle.sprints || []);
      return rankTeams(
        full.summaries
          .filter(
            (s) => bundle.teams.find((t: Row) => t.id === s.teamId)?.active || s.revenue !== 0,
          )
          .map((s) => ({
            teamId: s.teamId,
            teamName: s.teamName,
            revenue: s.revenue,
            netProfit: s.netProfit,
            grossProfit: s.grossProfit,
          })),
      );
    } catch {
      return [];
    }
  }, [bundle, products]);
  // Correction requests (not staff edits) may only change the entry's own products.
  const lockedLines = editor?.type === "correct" && !bundle?.manager;
  // FGD / market insight have no money or stock effect: edits save directly.
  const quickEdit =
    editor?.type === "correct" && !FINANCIAL_KINDS.includes(editor.data.kind);
  // A transfer is sent only after the sender ticks the declaration, and accepted
  // only after the receiver ticks that everything arrived.
  const confirmReady = !(
    (editor?.type === "record" &&
      editor.data.kind === "transfer" &&
      editor.data.data?.senderConfirmed !== true) ||
    (editor?.type === "review" &&
      editor.data.reviewType === "accept_transfer" &&
      editor.data.approve &&
      editor.data.receiverConfirmed !== true)
  );
  const [voucherZoom, setVoucherZoom] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<"pending" | "approved" | "rejected">("pending");
  // Leads only get their own team in `teams`; the transfer list names every team.
  const anyTeamName = (id: string) =>
    bundle?.transferTeams?.find((t: Row) => t.id === id)?.name || teamName(id);
  // Before staff approve a correction, replay the ledger with it applied so a stock
  // problem shows up (with the team, product and date) before pressing Save.
  const correctionWarning = useMemo(() => {
    if (
      editor?.type !== "review" ||
      editor.data.reviewType !== "review_correction" ||
      editor.data.status !== "pending" ||
      !editor.data.comparison ||
      !bundle?.manager
    )
      return "";
    const p = editor.data.comparison as Row;
    try {
      calculateLedger(
        (bundle.records || []).map((r: Row) =>
          r.id === editor.data.recordId
            ? { ...r, date: p.date, data: p.data, status: p.status }
            : r,
        ),
        products,
        { sprints: bundle.sprints || [] },
      );
      return "";
    } catch (e) {
      const err = e as Error & { details?: Row };
      const team = bundle.teams?.find((t: Row) => t.id === err.details?.teamId)?.name;
      return err.details?.code === "stock_short"
        ? `Approving this correction would break stock: ${team ? `Team "${team}" — ` : ""}${err.message}`
        : err.message;
    }
  }, [editor, bundle, products]);
  // Live stock check for each product line of a sale / return / transfer /
  // damage, with the same ledger the server uses: the most this entry can take
  // of a product, per line, or null when the line fits.
  const draft =
    editor?.type === "record" || editor?.type === "correct" ? editor.data : null;
  const lineShortfalls = useMemo<(number | null)[]>(() => {
    if (!draft || !bundle?.records || !STOCK_OUT_KINDS.includes(draft.kind))
      return [];
    const base: Row =
      editor?.type === "correct" && editor.original
        ? { ...editor.original, status: "posted" }
        : {
            id: "draft",
            status: draft.kind === "transfer" ? "transfer_pending" : "posted",
            createdAt: new Date().toISOString(),
          };
    return stockShortfalls(
      bundle.records,
      products,
      {
        ...base,
        teamId: draft.teamId,
        targetTeamId: draft.kind === "transfer" ? draft.targetTeamId || null : null,
        kind: draft.kind,
        date: draft.date,
        data: { ...draft.data, lines: draft.data.lines || [] },
      } as Parameters<typeof stockShortfalls>[2],
      bundle.sprints || [],
    );
  }, [draft, editor?.type, editor?.original, bundle, products]);
  const linesInvalid = lineShortfalls.some((x) => x !== null);
  // A stock error from the server, shown under the matching product line.
  const [lineError, setLineError] = useState<{ productId: string; message: string } | null>(null);
  useEffect(
    () => setLineError(null),
    [draft?.data?.lines, draft?.date, draft?.kind, draft?.teamId],
  );
  // With "purchases only in the sprint category", the category comes from the
  // sprint that contains the entry's own date (not today).
  const purchaseSprint =
    draft?.kind === "purchase" && bundle?.program?.settings?.enforceCategory
      ? bundle?.sprints?.find(
          (s: Row) =>
            s.teamId === draft.teamId &&
            s.startDate <= draft.date &&
            s.endDate >= draft.date,
        ) || null
      : undefined;
  const records = useMemo(
    () =>
      bundle?.records?.filter(
        (r: Row) =>
          (!filters.teamId ||
            r.teamId === filters.teamId ||
            r.targetTeamId === filters.teamId) &&
          (!filters.batchName ||
            bundle.teams.some(
              (t: Row) =>
                t.batchName === filters.batchName &&
                (t.id === r.teamId || t.id === r.targetTeamId),
            )) &&
          (!filters.from || r.date >= filters.from) &&
          (!filters.to || r.date <= filters.to) &&
          (!filters.categoryId ||
            r.data.categoryId === filters.categoryId ||
            r.data.lines?.some((l: Row) =>
              products.some(
                (p: Row) =>
                  p.id === l.productId && p.parentId === filters.categoryId,
              ),
            )) &&
          (!filters.productId ||
            r.data.lines?.some(
              (l: Row) => l.productId === filters.productId,
            )) &&
          (!filters.areaId || r.data.areaId === filters.areaId),
      ) || [],
    [bundle, filters, products],
  );
  const ownField = bundle?.fields?.find(
    (f: Row) => f.userId === bundle?.actor?.id && !f.checkOut,
  );
  const gps = () =>
    new Promise<Row>((resolve, reject) => {
      if (!navigator.geolocation) return reject(Error("This device has no GPS."));
      navigator.geolocation.getCurrentPosition(
        (p) =>
          resolve({
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            accuracy: p.coords.accuracy,
            capturedAt: new Date(p.timestamp).toISOString(),
          }),
        () => reject(Error("Could not get GPS. Turn on location and allow access.")),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
      );
    });
  const resumeAppTracking = async (body: Row) => {
    const r = await fetch("/api/tracking/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    asmApp.startTracking({
      trackId: d.track.id,
      token: d.token,
      ingestUrl: d.ingestUrl,
      intervalSeconds: d.intervalSeconds,
      expiresAt: d.expiresAt,
      title: d.title,
    });
    appTracking.refresh();
  };
  const fieldAction = async (action: string) => {
    setBusy(true);
    setError("");
    // Stop the app first so it can flush queued locations before check-out revokes the token.
    let stoppedTrackId: string | null = null;
    try {
      const position = await gps();
      if (action === "checkout" && asmApp.available()) {
        const st = asmApp.status();
        if (st?.active && st.trackId) {
          stoppedTrackId = st.trackId;
          asmApp.stopTracking(st.trackId);
          await new Promise((res) => setTimeout(res, 1500));
        }
      }
      const r = await fetch("/api/incubation/field", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            programId,
            position,
            areaId: fieldForm.areaId,
            carried: fieldForm.carried,
            steps: Number(fieldForm.steps) || 0,
            proofId: fieldForm.proofId || undefined,
          }),
        });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      if (action === "checkin" && d.tracking && asmApp.available()) {
        asmApp.startTracking({ ...d.tracking, title: d.tracking.title || bundle?.program?.name });
        appTracking.refresh();
      }
      stoppedTrackId = null;
      setMessage(
        action === "checkin"
          ? "Field session started."
          : d.autoCheckedOut
            ? "This session was already checked out automatically at 11 PM."
            : "Field session ended.",
      );
      if (action === "checkout")
        setFieldForm({
          areaId: fieldForm.areaId,
          steps: 0,
          carried: [],
          proofId: "",
        });
      await load();
    } catch (e) {
      setError((e as Error).message);
      // Check-out failed: the session is still open, so turn app tracking back on.
      if (stoppedTrackId)
        await resumeAppTracking({ trackId: stoppedTrackId }).catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  const openFieldId = ownField?.id,
    trackingMinutes = bundle?.program?.settings?.trackingMinutes;
  const inApp = appTracking.hasBridge;
  useEffect(() => {
    // In the Android app the native service sends locations; no browser ping loop.
    if (!openFieldId || !trackingMinutes || inApp) return;
    const timer = setInterval(
      () => {
        if (document.hidden) return;
        void gps()
          .then((position) =>
            fetch("/api/incubation/field", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "ping", programId, position }),
            }),
          )
          .catch(() => {});
      },
      Math.max(1, trackingMinutes) * 60000,
    );
    return () => clearInterval(timer);
  }, [openFieldId, programId, trackingMinutes, inApp]);
  useEffect(() => {
    if (!programId) return;
    const timer = setInterval(() => {
      // Never refresh under an open form or the data sheet: it would discard unsaved input.
      if (!document.hidden && !editor && !busy && !sheetOpen) void load();
    }, 60000);
    return () => clearInterval(timer);
  }, [programId, load, editor, busy, sheetOpen]);
  const upload = async (file: File, teamId: string) => {
    if (file.type.startsWith("image/")) {
      const originalName = file.name;
      const compress = (await import("browser-image-compression")).default;
      const compressed = await compress(file, {
        maxSizeMB: 1.5,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        fileType: "image/jpeg",
      });
      file = new File(
        [compressed],
        originalName.replace(/\.[^.]+$/, "") + ".jpg",
        { type: "image/jpeg" },
      );
    }
    const form = new FormData();
    form.set("file", file);
    form.set("programId", programId);
    form.set("teamId", teamId);
    const r = await uploadForm("/api/incubation/files", form),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    return d;
  };
  const uploadEditor = async (file?: File) => {
    if (!file || !editor) return;
    setBusy(true);
    try {
      const f = await upload(
        file,
        editor.data.teamId || bundle?.member?.teamId || "",
      );
      setEditor((e) =>
        e
          ? {
              ...e,
              data: { ...e.data, data: { ...e.data.data, voucherId: f.id } },
            }
          : e,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const newRecord = (kind: RecordKind = "sale", teamId?: string) =>
    setEditor({
      type: "record",
      data: {
        teamId:
          bundle?.member?.teamId ||
          teamId ||
          bundle?.teams?.find((t: Row) => t.active)?.id ||
          bundle?.teams?.[0]?.id ||
          "",
        kind,
        date: todayDhaka(),
        requestKey: crypto.randomUUID(),
        targetTeamId: "",
        data: {
          lines: [{ productId: "", quantity: "1", unitPrice: "", cash: "" }],
          amount: "",
          note: "",
          reason: "",
          findings: [""],
          actions: [""],
        },
      },
    });
  const editRecord = (r: Row) =>
    setEditor({
      type: "correct",
      original: r,
      data: {
        ...r,
        data: JSON.parse(JSON.stringify(r.data)),
        reason: "",
        void: false,
      },
    });
  const setValue = (key: string, value: any) =>
    setEditor((e) => (e ? { ...e, data: { ...e.data, [key]: value } } : e));
  const setData = (key: string, value: any) =>
    setEditor((e) =>
      e
        ? { ...e, data: { ...e.data, data: { ...e.data.data, [key]: value } } }
        : e,
    );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    setBusy(true);
    setError("");
    try {
      const d = editor.data;
      let action: string = editor.type,
        payload: Row = d;
      if (editor.type === "program") {
        payload = {
          ...d,
          endDate: d.endDate || null,
          settings: {
            ...d.settings,
            sessions: (d.settings.sessions || [])
              .map((v: string) => v.trim())
              .filter(Boolean),
            segments: (d.settings.segments || [])
              .map((v: string) => v.trim())
              .filter(Boolean),
            objections: (d.settings.objections || [])
              .map((v: string) => v.trim())
              .filter(Boolean),
            fgdRequiredCount: Number(d.settings.fgdRequiredCount || 1),
            salesReminder: d.settings.salesReminder !== false,
            fgdEveryDays:
              d.settings.fgdEveryDays === "" || d.settings.fgdEveryDays == null
                ? null
                : Number(d.settings.fgdEveryDays),
            sprintDays: Number(d.settings.sprintDays),
            maxFieldHours:
              d.settings.maxFieldHours === "" ||
              d.settings.maxFieldHours === null
                ? null
                : Number(d.settings.maxFieldHours),
            trackingMinutes: Number(d.settings.trackingMinutes),
            retentionDays: Number(d.settings.retentionDays),
          },
        };
        delete payload.id;
        const st = payload.settings;
        const check = (value: number | null, min: number, max: number, label: string, whole = true) => {
          if (value === null) return;
          if (!Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value)))
            throw Error(`${label} must be ${whole ? "a whole number " : ""}between ${min} and ${max}.`);
        };
        check(st.sprintDays, 1, 365, "Sprint length (days)");
        check(st.trackingMinutes, 1, 60, "GPS update interval (minutes)");
        check(st.retentionDays, 1, 730, "GPS history retention (days)");
        check(st.fgdEveryDays, 1, 30, "FGD reminder interval (days)");
        check(st.maxFieldHours, 0.25, 168, "Max field hours", false);
      }
      if (editor.type === "catalog")
        payload = { id: d.id, kind: d.kind, name: d.name, parentId: null };
      if (editor.type === "product") {
        action = "catalog_product";
        const variants = [...d.variants];
        const pending = (d.newVariant || "").trim();
        if (pending) {
          if (variants.some((x: Row) => x.variant.trim().toLowerCase() === pending.toLowerCase()))
            throw Error(`Variant "${pending}" is already in the list.`);
          variants.push({ variant: pending, unit: d.newUnit || "" });
        }
        for (const r of d.removed)
          if (r.used && !r.targetId)
            throw Error(`"${r.label}" has ${r.used} entries. Choose where to move them before saving.`);
        payload = {
          ...(d.id ? { id: d.id } : {}),
          name: d.name,
          parentId: d.parentId,
          unit: d.unit,
          variants: variants.map((x: Row) => ({
            ...(x.id ? { id: x.id } : {}),
            variant: x.variant,
            unit: x.unit || "",
          })),
          removed: d.removed.map((r: Row) => ({ id: r.id, targetId: r.targetId || null })),
        };
      }
      if (editor.type === "remove") {
        action = "catalog_delete";
        if (d.needsTarget && !d.targetId) throw Error("Choose where to move the existing data first.");
        payload = { id: d.id, whole: !!d.whole, targetId: d.targetId || null };
      }
      if ((editor.type === "record" || editor.type === "correct") && linesInvalid)
        throw Error("কিছু পণ্যের পরিমাণ স্টকের চেয়ে বেশি — লাল লেখা লাইনগুলো ঠিক করুন।");
      if (editor.type === "record" || editor.type === "correct") {
        const kind = d.kind as RecordKind,
          raw: Row = { ...d.data };
        if (
          [
            "purchase",
            "sale",
            "supplier_return",
            "transfer",
            "customer_refund",
            "damage",
          ].includes(kind)
        )
          raw.lines = raw.lines?.map((l: Row) => ({
            productId: l.productId,
            quantity: String(l.quantity),
            ...(kind !== "damage"
              ? { unitPrice: String(l.unitPrice || "0") }
              : {}),
            ...(kind === "sale" && l.cash !== "" && l.cash !== undefined
              ? { cash: String(l.cash) }
              : {}),
          }));
        else delete raw.lines;
        if (!["fund", "repayment", "expense", "cash_count"].includes(kind))
          delete raw.amount;
        if (kind !== "fgd") {
          delete raw.findings;
          delete raw.actions;
        } else {
          // No single line is required — only at least one finding or action.
          raw.findings = cleanFgdLines(raw.findings);
          raw.actions = cleanFgdLines(raw.actions);
          if (!raw.findings.length && !raw.actions.length)
            throw Error(
              "Please write at least one finding or next action from the FGD.",
            );
        }
        if (kind !== "transfer") {
          delete raw.senderConfirmed;
          delete raw.receiverConfirmed;
        }
        for (const key of Object.keys(raw))
          if (raw[key] === "") delete raw[key];
        if (editor.type === "record")
          payload = {
            teamId: d.teamId,
            targetTeamId: kind === "transfer" ? d.targetTeamId : null,
            kind,
            date: d.date,
            data: raw,
            requestKey: d.requestKey,
          };
        else
          payload = {
            recordId: d.id,
            version: d.version,
            date: d.date,
            data: raw,
            reason: d.reason,
            void: d.void || false,
          };
      }
      if (editor.type === "review") {
        action = d.reviewType;
        payload = {
          ...(action === "review_correction"
            ? { id: d.id }
            : { recordId: d.id }),
          approve: d.approve,
          reason:
            action === "accept_transfer" && d.approve && !String(d.reason || "").trim()
              ? "সব পণ্য বুঝে পেয়েছি"
              : d.reason,
          ...(action === "accept_transfer"
            ? { receiverConfirmed: d.approve ? d.receiverConfirmed === true : undefined }
            : { voucherId: d.data?.voucherId || undefined }),
        };
      }
      const result = await send(
        action,
        payload,
        editor.type === "program" ? d.id || "" : programId,
      );
      setEditor(null);
      setMessage(
        editor.type === "correct" && !bundle?.manager && !quickEdit
          ? "Correction request sent."
          : editor.type === "remove"
            ? "Deleted successfully."
            : "Saved successfully.",
      );
      if (editor.type === "program" && !programId)
        router.push("/dashboard/competitions/" + result.competitionId);
      else await load();
    } catch (e) {
      const err = e as Error & { details?: { productId?: string } };
      setError(err.message);
      // Point a stock error at the product line it is about.
      if (
        (editor.type === "record" || editor.type === "correct") &&
        err.details?.productId &&
        editor.data.data.lines?.some((l: Row) => l.productId === err.details?.productId)
      )
        setLineError({ productId: err.details.productId, message: err.message });
    } finally {
      setBusy(false);
    }
  };
  const download =async (format: string, scope?: string) => {
    setBusy(true);
    try {
      const q = new URLSearchParams({
        programId,
        format,
        ...(scope ? { sheet: scope } : {}),
        ...(personId ? { personId } : {}),
        ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
      });
      const r = await fetch(`/api/incubation/export?${q}`);
      if (!r.ok) throw Error((await r.json()).error);
      const blob = await r.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `Business_Incubation_${todayDhaka()}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const exportButtons = (scope?: string) => (
    <div
      className="inc-row"
      style={{ justifyContent: "end", margin: "12px 0" }}
    >
      {["xlsx", "pdf"].map((format) => (
        <button
          key={format}
          className="inc-btn"
          disabled={busy || !!reportError}
          onClick={() => download(format, scope)}
        >
          <Download size={15} />
          {format === "xlsx" ? "Excel" : "PDF"}
        </button>
      ))}
    </div>
  );
  // Old late entries still waiting for staff (late approval no longer exists).
  const legacyLate: Row[] =
    bundle?.records?.filter((r: Row) => r.status === "pending") || [];
  const reviewCounts = Object.fromEntries(
    (["pending", "approved", "rejected"] as const).map((st) => [
      st,
      [...(bundle?.corrections || []), ...(bundle?.fieldCorrections || [])].filter(
        (c: Row) => c.status === st,
      ).length + (st === "pending" ? legacyLate.length : 0),
    ]),
  ) as Record<"pending" | "approved" | "rejected", number>;
  // Requests staff must act on. Transfers wait for the receiving team lead, not staff.
  const pending = reviewCounts.pending;
  const reviewerName = (userId?: string | null) =>
    (userId &&
      (bundle?.staff?.find((u: Row) => u.id === userId)?.displayName ||
        bundle?.history?.find((h: Row) => h.actorId === userId)?.actorName)) ||
    "Staff";
  const transferDecision = (recordId: string) =>
    bundle?.history?.find(
      (h: Row) =>
        h.entityId === recordId &&
        ["accept_transfer", "review_late"].includes(h.action),
    );
  const notices = (
    <>
      {error && (
        <div role="alert" className="inc-notice inc-error">
          <ErrorText message={error} />
        </div>
      )}
      {reportError && (
        <div role="alert" className="inc-notice inc-error">
          <ErrorText message={reportError} />
        </div>
      )}
      {message && (
        <div role="status" className="inc-notice inc-row inc-between">
          {message}
          <button aria-label="Close" onClick={() => setMessage("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
  const filterCount = Object.values(filters).filter(Boolean).length;
  const filtersPanel = (
    <div className="inc-filters">
      <Field name="Batch">
        <select
          value={filters.batchName || ""}
          onChange={(e) =>
            setFilters({ ...filters, batchName: e.target.value, teamId: "" })
          }
        >
          <option value="">All batches</option>
          {bundle?.program?.batchNames.map((n: string) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </Field>
      <Field name="Sprint">
        <select
          value={
            bundle?.sprints?.find(
              (s: Row) =>
                filters.from === s.startDate &&
                filters.to === s.endDate &&
                filters.teamId === s.teamId &&
                filters.categoryId === s.categoryId,
            )?.id || ""
          }
          onChange={(e) => {
            const s = bundle?.sprints.find((s: Row) => s.id === e.target.value);
            setFilters(
              s
                ? {
                    ...filters,
                    batchName: "",
                    teamId: s.teamId,
                    from: s.startDate,
                    to: s.endDate,
                    categoryId: s.categoryId,
                    productId: "",
                  }
                : {},
            );
          }}
        >
          <option value="">Custom dates / all</option>
          {bundle?.sprints?.map((s: Row) => (
            <option key={s.id} value={s.id}>
              {teamName(s.teamId)} • {s.startDate}–{s.endDate}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Start">
        <input
          aria-label="Start date"
          type="date"
          value={filters.from || ""}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
        />
      </Field>
      <Field name="End">
        <input
          aria-label="End date"
          type="date"
          value={filters.to || ""}
          min={filters.from}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
        />
      </Field>
      <Field name="Team">
        <select
          value={filters.teamId || ""}
          onChange={(e) => setFilters({ ...filters, teamId: e.target.value })}
        >
          <option value="">All teams</option>
          {bundle?.teams?.map((t: Row) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Category">
        <select
          value={filters.categoryId || ""}
          onChange={(e) =>
            setFilters({
              ...filters,
              categoryId: e.target.value,
              productId: "",
            })
          }
        >
          <option value="">All categories</option>
          {categories.map((t: Row) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Product">
        <select
          value={filters.productId || ""}
          onChange={(e) =>
            setFilters({ ...filters, productId: e.target.value })
          }
        >
          <option value="">All products</option>
          {products
            .filter(
              (p: Row) =>
                !filters.categoryId || p.parentId === filters.categoryId,
            )
            .map((p: Row) => (
              <option key={p.id} value={p.id}>
                {productOption(p)}
              </option>
            ))}
        </select>
      </Field>
      <Field name="Area">
        <select
          value={filters.areaId || ""}
          onChange={(e) => setFilters({ ...filters, areaId: e.target.value })}
        >
          <option value="">All areas</option>
          {areas.map((a: Row) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <button
        className="inc-btn"
        onClick={() => setFilters({})}
        title="Reset filters"
      >
        <RefreshCw size={15} />
      </button>
    </div>
  );
  const filtersUI = (
    <details className="inc-filterbox" open={filterCount > 0}>
      <summary>
        <Filter size={15} /> Filters
        {filterCount > 0 && <span className="inc-filter-active">{filterCount} on</span>}
      </summary>
      {filtersPanel}
    </details>
  );
  const recordsTable = (rows: Row[]) => (
    <GridTable
      rows={rows}
      columns={[
        {
          title: "Date / submitted",
          render: (r) => (
            <>
              <b>{r.date}</b>
              <div className="inc-sub">
                Day{" "}
                {Math.floor(
                  (Date.parse(r.date) - Date.parse(bundle?.program.startDate)) /
                    86400000,
                ) + 1}
              </div>
              <div className="inc-sub">{stamp(r.createdAt)}</div>
            </>
          ),
        },
        {
          title: "Team",
          render: (r) => (
            <>
              {teamName(r.teamId)}
              {r.targetTeamId && (
                <div className="inc-sub">→ {teamName(r.targetTeamId)}</div>
              )}
            </>
          ),
        },
        {
          title: "Details",
          render: (r) => (
            <div className="wrap">
              {r.data.lines?.map((l: Row, i: number) => (
                <div key={i}>
                  {productName(l.productId)} × {l.quantity}{" "}
                  {l.unitPrice && `• ৳${l.unitPrice}`}
                </div>
              ))}
              {r.data.amount && money(Math.round(Number(r.data.amount) * 100))}
              {r.kind === "fgd" && r.data.findings?.join(" • ")}
              {r.kind === "insight" && r.data.segment}
            </div>
          ),
        },
        {
          title: "Voucher",
          render: (r) =>
            r.data.voucherId ? (
              <a
                href={`/api/incubation/files/${r.data.voucherId}`}
                target="_blank"
                rel="noreferrer"
              >
                <FileText size={17} />
              </a>
            ) : (
              "—"
            ),
        },
        { title: "Status", render: (r) => <Badge value={r.status} /> },
        {
          title: "Corrections",
          render: (r) => (
            <div className="inc-row">
              <span className="inc-sub">{Math.max(0, r.version - 1)}×</span>
              {r.status === "posted" &&
                (bundle?.manager ||
                  bundle?.member?.isLead ||
                  (!FINANCIAL_KINDS.includes(r.kind) &&
                    r.enteredBy === bundle?.actor?.id)) && (
                  <button className="inc-btn" onClick={() => editRecord(r)}>
                    {bundle?.manager || !FINANCIAL_KINDS.includes(r.kind)
                      ? "Edit"
                      : "Correction request"}
                  </button>
                )}
            </div>
          ),
        },
      ]}
    />
  );
  const reconciliation =
    bundle?.manager && bundle?.program
      ? [
          ...bundle.teams.flatMap((t: Row) => [
            ...(!t.members.some((m: Row) => m.isLead)
              ? [{ team: t.name, issue: "No team lead" }]
              : []),
            ...(!bundle.sprints.some(
              (sp: Row) =>
                sp.teamId === t.id &&
                sp.startDate <= todayDhaka() &&
                sp.endDate >= todayDhaka(),
            )
              ? [{ team: t.name, issue: "No sprint today" }]
              : []),
          ]),
          ...bundle.ledger.summaries.flatMap((v: Row) => [
            ...(v.cash < 0
              ? [
                  {
                    team: teamName(v.teamId),
                    issue: "Cash balance is negative: " + money(v.cash),
                  },
                ]
              : []),
            ...(v.variance
              ? [
                  {
                    team: teamName(v.teamId),
                    issue:
                      "Difference between sales value and cash received: " +
                      money(v.variance),
                  },
                ]
              : []),
            ...(v.cashDifference
              ? [
                  {
                    team: teamName(v.teamId),
                    issue: "Cash count mismatch: " + money(v.cashDifference),
                  },
                ]
              : []),
            ...(v.principalOutstanding
              ? [
                  {
                    team: teamName(v.teamId),
                    issue:
                      "Principal outstanding: " + money(v.principalOutstanding),
                  },
                ]
              : []),
          ]),
          ...bundle.fields
            .filter((f: Row) => !f.checkOut)
            .map((f: Row) => ({
              team: teamName(f.teamId),
              issue: f.userName + " — check-out pending since " + stamp(f.checkIn),
            })),
          ...bundle.records
            .filter((r: Row) =>
              ["pending", "transfer_pending"].includes(r.status),
            )
            .map((r: Row) => ({
              team: teamName(r.teamId),
              issue: label(r.kind) + " — " + r.status,
            })),
        ]
      : [];
  const editorUI = (
    <>
      {editor && (
        <div
          className="inc-modal-bg"
          // Close only when the press both starts and ends on the backdrop, so a text
          // selection dragged outside the form does not throw the input away.
          onMouseDown={(e) => {
            backdropPress.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (backdropPress.current && e.target === e.currentTarget && !busy) setEditor(null);
            backdropPress.current = false;
          }}
        >
          <form className="inc-modal" onSubmit={submit}>
            <div className="inc-modal-head inc-row inc-between">
              <div>
                <div className="inc-eyebrow" style={{ color: "#558568" }}>
                  BUSINESS INCUBATION
                </div>
                <h2 style={{ margin: "6px 0 0" }}>
                  {
                    {
                      program: "Program setup",
                      team: "Create / edit team",
                      catalog: { category: "Category", area: "Area" }[editor.data.kind as string] || "Catalog",
                      product: editor.data.id ? "Edit product" : "New product",
                      remove: "Delete " + (editor.data.label || ""),
                      sprint: "Sprint and category",
                      record: label(editor.data.kind),
                      correct: bundle?.manager || quickEdit
                        ? "Edit data"
                        : "Correction request",
                      review: "Review request",
                    }[editor.type]
                  }
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close form"
                className="inc-btn"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="inc-modal-body">
              {error && (
                <div role="alert" className="inc-notice inc-error">
                  <ErrorText message={error} />
                </div>
              )}
              {editor.type === "program" && (
                <>
                  <div className="inc-form-grid">
                    <Field name="Program name">
                      <input
                        required
                        value={editor.data.name}
                        onChange={(e) => setValue("name", e.target.value)}
                      />
                    </Field>
                    <Field name="Status">
                      <select
                        value={editor.data.status}
                        onChange={(e) => setValue("status", e.target.value)}
                      >
                        {(editor.data.id
                          ? [
                              bundle?.program?.status || "draft",
                              ...allowedTransitions(bundle?.program?.status || "draft"),
                            ]
                          : ["draft", "active"]
                        ).map((s) => (
                          <option key={s} value={s}>
                            {STATUS_LABELS[s] || s}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field name="Start date">
                      <input
                        required
                        type="date"
                        value={editor.data.startDate}
                        onChange={(e) => setValue("startDate", e.target.value)}
                      />
                    </Field>
                    <Field name="End date (optional)">
                      <input
                        type="date"
                        min={editor.data.startDate}
                        value={editor.data.endDate}
                        onChange={(e) => setValue("endDate", e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field name="Description">
                    <textarea
                      value={editor.data.description}
                      onChange={(e) => setValue("description", e.target.value)}
                    />
                  </Field>
                  {editor.data.id && isProgramLocked(bundle?.program?.status || "") && (
                    <div className="inc-notice">
                      This program is &quot;{STATUS_LABELS[bundle?.program?.status] || bundle?.program?.status}&quot;.
                      Only the status can be changed. To edit anything else, reopen it with a reason first.
                    </div>
                  )}
                  {(editor.data.status === "closed" ||
                    (editor.data.id &&
                      transitionNeedsReason(bundle?.program?.status || "", editor.data.status))) && (
                    <Field
                      name={
                        editor.data.status === "closed"
                          ? "Reason for closing with unsettled balances"
                          : "Reason for the status change (required)"
                      }
                    >
                      <textarea
                        value={editor.data.reason || ""}
                        onChange={(e) => setValue("reason", e.target.value)}
                      />
                    </Field>
                  )}
                  <div className="inc-form-grid">
                    <Field name="Batches">
                      <div className="inc-checklist">
                        {(
                          bundle?.batches ||
                          bundle?.programs?.flatMap((p: Row) =>
                            p.batchNames.map((batchName: string) => ({
                              batchName,
                            })),
                          ) ||
                          []
                        )
                          .filter(
                            (b: Row, i: number, a: Row[]) =>
                              a.findIndex(
                                (x) => x.batchName === b.batchName,
                              ) === i,
                          )
                          .filter(
                            (b: Row) =>
                              showFinishedBatches ||
                              b.running !== false ||
                              editor.data.batchNames.includes(b.batchName),
                          )
                          .map((b: Row) => (
                            <label key={b.batchName}>
                              <input
                                type="checkbox"
                                checked={editor.data.batchNames.includes(
                                  b.batchName,
                                )}
                                onChange={(e) =>
                                  setValue(
                                    "batchNames",
                                    e.target.checked
                                      ? [...editor.data.batchNames, b.batchName]
                                      : editor.data.batchNames.filter(
                                          (x: string) => x !== b.batchName,
                                        ),
                                  )
                                }
                              />
                              {b.batchName}
                            </label>
                          ))}
                      </div>
                      {bundle?.batches?.some((b: Row) => b.running === false) && (
                        <button
                          type="button"
                          style={{ marginTop: 6, fontSize: 12, textDecoration: "underline" }}
                          onClick={() => setShowFinishedBatches((v) => !v)}
                        >
                          {showFinishedBatches ? "Hide finished batches" : "Show finished batches"}
                        </button>
                      )}
                    </Field>
                    <Field name="Staff who receive this program's daily reminders (every teacher in the course can manage it)">
                      <div className="inc-checklist">
                        {bundle?.staff?.map((s: Row) => (
                          <label key={s.id}>
                            <input
                              type="checkbox"
                              checked={editor.data.staffIds.includes(s.id)}
                              onChange={(e) =>
                                setValue(
                                  "staffIds",
                                  e.target.checked
                                    ? [...editor.data.staffIds, s.id]
                                    : editor.data.staffIds.filter(
                                        (x: string) => x !== s.id,
                                      ),
                                )
                              }
                            />
                            {s.displayName}
                          </label>
                        ))}
                      </div>
                    </Field>
                  </div>
                  <div className="inc-form-grid">
                    {[
                      ["sprintDays", "Sprint length (days)", true],
                      ["maxFieldHours", "Max field hours (optional)", false],
                      [
                        "trackingMinutes",
                        "GPS update interval while page is open (minutes)",
                        true,
                      ],
                      ["retentionDays", "Keep GPS history for (days)", true],
                    ].map(([key, title, required]) => (
                      <Field key={String(key)} name={String(title)}>
                        <input
                          type="text"
                          inputMode={key === "maxFieldHours" ? "decimal" : "numeric"}
                          min={key === "maxFieldHours" ? 0.25 : 1}
                          max={
                            key === "trackingMinutes"
                              ? 60
                              : key === "retentionDays"
                                ? 730
                                : key === "maxFieldHours"
                                  ? 168
                                  : 365
                          }
                          step={key === "maxFieldHours" ? 0.25 : 1}
                          required={!!required}
                          value={editor.data.settings[String(key)] ?? ""}
                          onChange={(e) =>
                            setValue("settings", {
                              ...editor.data.settings,
                              [String(key)]: numericOnly(e.target.value, key === "maxFieldHours"),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <label className="inc-row">
                    <input
                      type="checkbox"
                      checked={editor.data.settings.enforceCategory}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          enforceCategory: e.target.checked,
                        })
                      }
                    />
                    Purchases only in the team's current sprint category
                  </label>
                  <div className="inc-form-grid">
                    {[
                      ["sessions", "Sales sessions"],
                      ["segments", "Customer segments"],
                      ["objections", "Common objections"],
                    ].map(([key, title]) => (
                      <Field key={key} name={title + " (one per line)"}>
                        <textarea
                          value={(editor.data.settings[key] || []).join("\n")}
                          onChange={(e) =>
                            setValue("settings", {
                              ...editor.data.settings,
                              [key]: e.target.value.split("\n"),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <label className="inc-row">
                    <input
                      type="checkbox"
                      checked={!!editor.data.settings.sessionsRequired}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          sessionsRequired: e.target.checked,
                        })
                      }
                    />
                    Sales session is required
                  </label>
                  <label className="inc-row">
                    <input
                      type="checkbox"
                      checked={!!editor.data.settings.whyBoughtRequired}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          whyBoughtRequired: e.target.checked,
                        })
                      }
                    />
                    “Why they bought” is required in insights
                  </label>
                  <label className="inc-row">
                    <input
                      type="checkbox"
                      checked={editor.data.settings.salesReminder !== false}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          salesReminder: e.target.checked,
                        })
                      }
                    />
                    Remind the team lead and staff when yesterday's sales are missing
                  </label>
                  <Field name="FGD reminder: at least one FGD every N days (blank = off)">
                    <input
                      type="text"
                      inputMode="numeric"
                      min={1}
                      max={30}
                      value={editor.data.settings.fgdEveryDays ?? ""}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          fgdEveryDays: numericOnly(e.target.value, false),
                        })
                      }
                    />
                  </Field>
                  <Field name="Expense types (one per line)">
                    <textarea
                      value={editor.data.settings.expenseTypes.join("\n")}
                      onChange={(e) =>
                        setValue("settings", {
                          ...editor.data.settings,
                          expenseTypes: e.target.value.split("\n"),
                        })
                      }
                    />
                  </Field>
                  <div className="inc-notice">
                    Students attach a voucher for purchases and for returns to a merchant; proof for
                    transfers between teams is optional. Entries post straight away; a student entry dated
                    before yesterday needs a written reason. Within a sprint, every purchase counts toward that sprint&apos;s sales.
                    Profit stays with the team.
                  </div>
                </>
              )}
              {editor.type === "team" && (
                <>
                  <Field name="Batch">
                    <select
                      required
                      value={editor.data.batchName || ""}
                      onChange={(e) =>
                        setEditor((x) =>
                          x
                            ? {
                                ...x,
                                data: {
                                  ...x.data,
                                  batchName: e.target.value,
                                  studentIds: [],
                                  leadId: "",
                                },
                              }
                            : x,
                        )
                      }
                    >
                      <option value="">Select batch</option>
                      {bundle?.program.batchNames.map((n: string) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </Field>
                  {!editor.data.id && (
                    <Field name="Copy from a previous competition group (optional)">
                      <select
                        value=""
                        onChange={(e) => {
                          const g = bundle?.groupTemplates?.find(
                            (g: Row) => g.id === e.target.value,
                          );
                          if (!g) return;
                          const members = (g.members || []) as Row[];
                          const selected = (bundle?.roster || []).filter(
                            (s: Row) =>
                              s.batchName === g.batchName &&
                              members.some(
                                (m) => String(m.roll) === String(s.roll),
                              ),
                          );
                          setEditor((x) =>
                            x
                              ? {
                                  ...x,
                                  data: {
                                    ...x.data,
                                    batchName: g.batchName,
                                    name: g.groupName,
                                    studentIds: selected.map((s: Row) => s.id),
                                    leadId:
                                      selected.find((s: Row) =>
                                        members.some(
                                          (m) =>
                                            String(m.roll) === String(s.roll) &&
                                            m.isLeader,
                                        ),
                                      )?.id || "",
                                  },
                                }
                              : x,
                          );
                        }}
                      >
                        <option value="">
                          Select a group, then check members and team lead
                        </option>
                        {bundle?.groupTemplates
                          ?.filter(
                            (g: Row) => g.batchName === editor.data.batchName,
                          )
                          .map((g: Row) => (
                            <option key={g.id} value={g.id}>
                              {g.groupName}
                            </option>
                          ))}
                      </select>
                    </Field>
                  )}
                  <Field name="Team name">
                    <input
                      required
                      value={editor.data.name}
                      onChange={(e) => setValue("name", e.target.value)}
                    />
                  </Field>
                  <Field
                    name={`Select members from enrolled students · নির্বাচিত ${editor.data.studentIds.length} জন`}
                  >
                    <div className="inc-checklist">
                      {bundle?.roster
                        ?.filter(
                          (s: Row) => s.batchName === editor.data.batchName,
                        )
                        // Saved members of this team first, so they are visible without
                        // scrolling (sorted by saved state so rows don't jump on click).
                        .sort((a: Row, b: Row) => {
                          const saved = (s: Row) =>
                            Number(
                              !!bundle.teams
                                .find((t: Row) => t.id === editor.data.id)
                                ?.members.some((m: Row) => m.studentId === s.id),
                            );
                          return saved(b) - saved(a);
                        })
                        .map((s: Row) => {
                          const other = bundle.teams.find(
                            (t: Row) =>
                              t.id !== editor.data.id &&
                              t.members.some((m: Row) => m.studentId === s.id),
                          );
                          const taken = !!other;
                          return (
                            <label key={s.id}>
                              <input
                                type="checkbox"
                                disabled={taken}
                                checked={editor.data.studentIds.includes(s.id)}
                                onChange={(e) => {
                                  setValue(
                                    "studentIds",
                                    e.target.checked
                                      ? [...editor.data.studentIds, s.id]
                                      : editor.data.studentIds.filter(
                                          (x: string) => x !== s.id,
                                        ),
                                  );
                                  if (
                                    !e.target.checked &&
                                    editor.data.leadId === s.id
                                  )
                                    setValue("leadId", "");
                                }}
                              />
                              {s.batchName} · {s.roll} · {s.name}
                              {editor.data.leadId === s.id && (
                                <span className="inc-lead" style={{ marginLeft: 6 }}>
                                  ★ Team lead
                                </span>
                              )}
                              {taken && ` (in another team: ${other.name})`}
                            </label>
                          );
                        })}
                    </div>
                  </Field>
                  <Field name="Team lead · টিম লিডার (শুধু লিডার টাকা-পয়সার এন্ট্রি দিতে পারে)">
                    <select
                      required
                      value={editor.data.leadId || ""}
                      onChange={(e) => setValue("leadId", e.target.value)}
                    >
                      <option value="">Select from members</option>
                      {bundle?.roster
                        ?.filter((s: Row) =>
                          editor.data.studentIds.includes(s.id),
                        )
                        .map((s: Row) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.roll})
                          </option>
                        ))}
                    </select>
                  </Field>
                  <label className="inc-row">
                    <input
                      type="checkbox"
                      checked={editor.data.active}
                      onChange={(e) => setValue("active", e.target.checked)}
                    />
                    Active team
                  </label>
                </>
              )}
              {editor.type === "catalog" && (
                <Field name="Name">
                  <input
                    required
                    autoFocus
                    value={editor.data.name}
                    onChange={(e) => setValue("name", e.target.value)}
                  />
                </Field>
              )}
              {editor.type === "product" && (() => {
                const d = editor.data;
                const usage = bundle?.catalogUsage || {};
                // Items the deleted variants' entries can move to: this product's own
                // remaining rows, plus other products in the (new) category.
                const targets = [
                  ...products
                    .filter(
                      (p: Row) =>
                        p.id === d.baseId || d.variants.some((x: Row) => x.id === p.id),
                    )
                    .map((p: Row) => ({
                      ...p,
                      name: d.name || p.name,
                      variant: d.variants.find((x: Row) => x.id === p.id)?.variant ?? p.variant,
                    })),
                  ...products.filter(
                    (p: Row) => p.parentId === d.parentId && !d.allIds.includes(p.id),
                  ),
                ];
                const addVariant = () => {
                  const name = (d.newVariant || "").trim();
                  if (!name) return;
                  if (d.variants.some((x: Row) => x.variant.trim().toLowerCase() === name.toLowerCase())) {
                    setError(`Variant "${name}" is already in the list.`);
                    return;
                  }
                  setError("");
                  setEditor((e) =>
                    e
                      ? {
                          ...e,
                          data: {
                            ...e.data,
                            variants: [...e.data.variants, { variant: name, unit: e.data.newUnit || "" }],
                            newVariant: "",
                            newUnit: "",
                          },
                        }
                      : e,
                  );
                };
                const removeVariant = (i: number) => {
                  const x = d.variants[i];
                  setEditor((e) =>
                    e
                      ? {
                          ...e,
                          data: {
                            ...e.data,
                            variants: e.data.variants.filter((_: Row, j: number) => j !== i),
                            removed: x.id
                              ? [
                                  ...e.data.removed,
                                  { ...x, label: x.variant, used: usage[x.id] || 0, targetId: "" },
                                ]
                              : e.data.removed,
                          },
                        }
                      : e,
                  );
                };
                const setVariant = (i: number, key: string, value: string) =>
                  setValue(
                    "variants",
                    d.variants.map((x: Row, j: number) => (i === j ? { ...x, [key]: value } : x)),
                  );
                return (
                  <>
                    <div className="inc-form-grid">
                      <Field name="Product name">
                        <input
                          required
                          autoFocus
                          value={d.name}
                          onChange={(e) => setValue("name", e.target.value)}
                        />
                      </Field>
                      <Field name="Category">
                        <select
                          required
                          value={d.parentId || ""}
                          onChange={(e) =>
                            setEditor((x) =>
                              x
                                ? {
                                    ...x,
                                    data: {
                                      ...x.data,
                                      parentId: e.target.value,
                                      // Replacement items must be in the new category.
                                      removed: x.data.removed.map((r: Row) => ({ ...r, targetId: "" })),
                                    },
                                  }
                                : x,
                            )
                          }
                        >
                          <option value="">Select</option>
                          {categories.map((c: Row) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field name="Unit">
                        <input
                          required
                          value={d.unit}
                          onChange={(e) => setValue("unit", e.target.value)}
                          placeholder="piece / kg / packet"
                        />
                      </Field>
                    </div>
                    <div className="inc-cat-variants">
                      <b>Variants ({d.variants.length})</b>
                      <p className="inc-sub" style={{ margin: "4px 0 10px" }}>
                        {d.variants.length
                          ? "Entries for this product must pick one of these variants."
                          : "No variants. The product itself is used in entries."}
                      </p>
                      {d.variants.map((x: Row, i: number) => (
                        <div className="inc-cat-variant" key={x.id || "new-" + i}>
                          <input
                            aria-label="Variant name"
                            required
                            value={x.variant}
                            onChange={(e) => setVariant(i, "variant", e.target.value)}
                          />
                          <input
                            aria-label="Variant unit"
                            className="inc-cat-unit"
                            value={x.unit || ""}
                            placeholder={d.unit || "unit"}
                            onChange={(e) => setVariant(i, "unit", e.target.value)}
                          />
                          {!x.id ? (
                            <small className="inc-sub">new</small>
                          ) : usage[x.id] ? (
                            <small className="inc-sub">{usage[x.id]} entries</small>
                          ) : null}
                          <button
                            type="button"
                            className="inc-btn"
                            aria-label={"Remove variant " + x.variant}
                            title="Remove variant"
                            onClick={() => removeVariant(i)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                      <details className="inc-cat-create">
                        <summary>
                          <Plus size={15} /> Create variant
                        </summary>
                        <div className="inc-cat-variant">
                          <input
                            aria-label="New variant name"
                            value={d.newVariant || ""}
                            placeholder="e.g. 100g / red / large"
                            onChange={(e) => setValue("newVariant", e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addVariant();
                              }
                            }}
                          />
                          <input
                            aria-label="New variant unit"
                            className="inc-cat-unit"
                            value={d.newUnit || ""}
                            placeholder={d.unit || "unit"}
                            onChange={(e) => setValue("newUnit", e.target.value)}
                          />
                          <button type="button" className="inc-btn primary" onClick={addVariant}>
                            <Plus size={15} /> Add
                          </button>
                        </div>
                      </details>
                    </div>
                    {d.removed.length > 0 && (
                      <div className="inc-notice inc-warn">
                        <b>Variants to delete on save</b>
                        {d.removed.map((r: Row) => (
                          <div className="inc-cat-removed" key={r.id}>
                            <span>
                              {r.label}
                              {r.used ? ` · ${r.used} entries` : " · no entries"}
                            </span>
                            {r.used > 0 && (
                              <select
                                required
                                aria-label={"Move entries of " + r.label}
                                value={r.targetId}
                                onChange={(e) =>
                                  setValue(
                                    "removed",
                                    d.removed.map((y: Row) =>
                                      y.id === r.id ? { ...y, targetId: e.target.value } : y,
                                    ),
                                  )
                                }
                              >
                                <option value="">Move entries to…</option>
                                {targets
                                  .filter((p: Row) => !d.removed.some((y: Row) => y.id === p.id))
                                  .map((p: Row) => (
                                    <option key={p.id} value={p.id}>
                                      {productLabel(p)}
                                    </option>
                                  ))}
                              </select>
                            )}
                            <button
                              type="button"
                              className="inc-btn"
                              onClick={() =>
                                setEditor((e) =>
                                  e
                                    ? {
                                        ...e,
                                        data: {
                                          ...e.data,
                                          removed: e.data.removed.filter((y: Row) => y.id !== r.id),
                                          variants: [
                                            ...e.data.variants,
                                            { id: r.id, variant: r.variant, unit: r.unit },
                                          ],
                                        },
                                      }
                                    : e,
                                )
                              }
                            >
                              Undo
                            </button>
                          </div>
                        ))}
                        <p className="inc-sub" style={{ margin: "6px 0 0" }}>
                          Entries (purchases, sales, costs) of a deleted variant move to the item you
                          choose and are counted there. The move is saved in the audit log.
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}
              {editor.type === "remove" && (() => {
                const d = editor.data;
                const options: Row[] =
                  d.kind === "category"
                    ? categories.filter((c: Row) => c.id !== d.id)
                    : d.kind === "area"
                      ? areas.filter((a: Row) => a.id !== d.id)
                      : products.filter(
                          (p: Row) => p.parentId === d.parentId && !d.ids.includes(p.id),
                        );
                return (
                  <>
                    <p>
                      <b>{d.label}</b>
                      {d.kind === "product" && d.whole && d.variantCount > 0
                        ? ` and its ${d.variantCount} variant(s)`
                        : ""}{" "}
                      will be deleted permanently.
                    </p>
                    {d.needsTarget ? (
                      <>
                        <div className="inc-notice inc-warn">
                          {d.kind === "category"
                            ? `This category has ${d.productCount} product item(s) and ${d.used} linked entries/sprints. They move to the category you choose; a product with the same name there is merged into it.`
                            : `This is used in ${d.used} entries. They move to the item you choose, and all their purchases, sales and costs are counted under it.`}{" "}
                          The move is recorded in the audit log.
                        </div>
                        <Field
                          name={
                            d.kind === "category"
                              ? "Move to category"
                              : d.kind === "area"
                                ? "Move to area"
                                : "Move entries to product / variant"
                          }
                        >
                          <select
                            required
                            value={d.targetId || ""}
                            onChange={(e) => setValue("targetId", e.target.value)}
                          >
                            <option value="">Select</option>
                            {options.map((o: Row) => (
                              <option key={o.id} value={o.id}>
                                {d.kind === "product" ? productLabel(o) : o.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {!options.length && (
                          <p className="inc-sub">
                            {d.kind === "product"
                              ? "There is no other product in this category. Create the replacement product first."
                              : "Create the replacement first."}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="inc-sub">Nothing uses it, so it is deleted directly.</p>
                    )}
                  </>
                );
              })()}
              {editor.type === "sprint" && (
                <>
                  <div className="inc-form-grid">
                    <Field name="Team">
                      <select
                        required
                        value={editor.data.teamId}
                        onChange={(e) => setValue("teamId", e.target.value)}
                      >
                        {bundle?.teams.map((t: Row) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field name="Category">
                      <select
                        required
                        value={editor.data.categoryId}
                        onChange={(e) => setValue("categoryId", e.target.value)}
                      >
                        <option value="">Select</option>
                        {categories.map((c: Row) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field name="Start">
                      <input
                        required
                        type="date"
                        value={editor.data.startDate}
                        onChange={(e) => {
                          const d = new Date(`${e.target.value}T00:00:00Z`);
                          d.setUTCDate(
                            d.getUTCDate() +
                              Number(bundle?.program.settings.sprintDays) -
                              1,
                          );
                          setEditor((x) =>
                            x
                              ? {
                                  ...x,
                                  data: {
                                    ...x.data,
                                    startDate: e.target.value,
                                    endDate: d.toISOString().slice(0, 10),
                                  },
                                }
                              : x,
                          );
                        }}
                      />
                    </Field>
                    <Field name="End">
                      <input
                        required
                        type="date"
                        min={editor.data.startDate}
                        value={editor.data.endDate}
                        onChange={(e) => setValue("endDate", e.target.value)}
                      />
                    </Field>
                  </div>
                  <button
                    type="button"
                    className="inc-btn"
                    onClick={() => {
                      const d = new Date(`${editor.data.startDate}T00:00:00Z`);
                      d.setUTCDate(
                        d.getUTCDate() +
                          Number(bundle?.program.settings.sprintDays) -
                          1,
                      );
                      setValue("endDate", d.toISOString().slice(0, 10));
                    }}
                  >
                    Set end date from the program's {bundle?.program.settings.sprintDays}-day
                    sprint length
                  </button>
                </>
              )}
              {(editor.type === "record" || editor.type === "correct") && (
                <>
                  <div className={editor.original ? "inc-form-grid" : ""}>
                    {editor.original && (
                      <aside className="inc-old">
                        <h3>Current values — read only</h3>
                        <dl>
                          <dt>Date / type</dt>
                          <dd>
                            {editor.original.date} ·{" "}
                            {label(editor.original.kind)}
                          </dd>
                          {editor.original.data.lines?.map(
                            (l: Row, i: number) => (
                              <div key={i}>
                                <dt>{productName(l.productId)}</dt>
                                <dd>
                                  {l.quantity} × ৳{l.unitPrice || 0}
                                  {l.cash !== undefined &&
                                    ` / received ৳${l.cash}`}
                                </dd>
                              </div>
                            ),
                          )}
                          <dt>Amount / reason / note</dt>
                          <dd>
                            {editor.original.data.amount || ""}
                            <br />
                            {editor.original.data.reason}
                            <br />
                            {editor.original.data.note}
                          </dd>
                          <dt>Findings / Actions / Insights</dt>
                          <dd>
                            <RecordSnapshot
                              record={{
                                data: {
                                  findings: editor.original.data.findings,
                                  actions: editor.original.data.actions,
                                  segment: editor.original.data.segment,
                                  objections: editor.original.data.objections,
                                  whyBought: editor.original.data.whyBought,
                                  bestArea: editor.original.data.bestArea,
                                },
                              }}
                              products={products}
                            />
                          </dd>
                          <dt>Version</dt>
                          <dd>{editor.original.version}</dd>
                        </dl>
                      </aside>
                    )}
                    <div style={{ display: "grid", gap: 16 }}>
                      <div className="inc-form-grid">
                        <Field name="Team">
                          <select
                            required
                            disabled={student || editor.type === "correct"}
                            value={editor.data.teamId}
                            onChange={(e) => setValue("teamId", e.target.value)}
                          >
                            {bundle?.teams.map((t: Row) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field name="Business date">
                          <input
                            type="date"
                            required
                            min={bundle?.program.startDate}
                            max={todayDhaka()}
                            value={editor.data.date}
                            onChange={(e) => setValue("date", e.target.value)}
                          />
                          {student &&
                            editor.type === "record" &&
                            FINANCIAL_KINDS.includes(editor.data.kind) && (
                              <small className="inc-sub">
                                {isLate(editor.data.date)
                                  ? "আগের তারিখ: নিচে “Reason” ঘরে কারণ লিখুন। এন্ট্রি সঙ্গে সঙ্গে পোস্ট হবে।"
                                  : "আজ বা গতকালের এন্ট্রিতে কারণ লাগবে না।"}
                              </small>
                            )}
                          {purchaseSprint !== undefined && (
                            <small className="inc-sub">
                              {purchaseSprint
                                ? `এই তারিখের ক্যাটাগরি: ${categories.find((c: Row) => c.id === purchaseSprint.categoryId)?.name || "?"} (${purchaseSprint.startDate} — ${purchaseSprint.endDate})`
                                : "এই তারিখে আপনার টিমের কোনো স্প্রিন্ট নেই — স্প্রিন্টের ভেতরের তারিখ দিন।"}
                            </small>
                          )}
                        </Field>
                      </div>
                      {[
                        "purchase",
                        "sale",
                        "supplier_return",
                        "transfer",
                        "customer_refund",
                        "damage",
                      ].includes(editor.data.kind) && (
                        <div className="inc-lines">
                          <h3>
                            {editor.original
                              ? "Corrected product lines"
                              : "Product lines"}
                          </h3>
                          {editor.data.data.lines?.map((l: Row, i: number) => (
                            <div className="inc-line" key={i}>
                              <Field name="Product / variant">
                                <select
                                  required
                                  disabled={lockedLines}
                                  title={
                                    lockedLines
                                      ? "A correction can only change products already in this entry."
                                      : undefined
                                  }
                                  value={l.productId}
                                  onChange={(e) =>
                                    setData(
                                      "lines",
                                      editor.data.data.lines.map(
                                        (x: Row, j: number) =>
                                          i === j
                                            ? {
                                                ...x,
                                                productId: e.target.value,
                                              }
                                            : x,
                                      ),
                                    )
                                  }
                                >
                                  <option value="">Select product</option>
                                  {selectableProducts(products, [
                                    l.productId,
                                    ...(editor.data.kind === "purchase" ? [] : heldProductIds(editor.data.teamId)),
                                  ])
                                    .filter(
                                      (p: Row) =>
                                        editor.type === "correct" ||
                                        ![
                                          "sale",
                                          "supplier_return",
                                          "transfer",
                                          "damage",
                                        ].includes(editor.data.kind) ||
                                        (bundle?.ledger?.stocks[
                                          editor.data.teamId + "|" + p.id
                                        ]?.quantity || 0) -
                                          (bundle?.ledger?.reserved?.[
                                            editor.data.teamId + "|" + p.id
                                          ] || 0) >
                                          0,
                                    )
                                    .map((p: Row) => (
                                      <option key={p.id} value={p.id}>
                                        {productOption(p)} ({p.unit})
                                        {editor.data.kind === "sale"
                                          ? " · available " +
                                            ((bundle?.ledger?.stocks[
                                              editor.data.teamId + "|" + p.id
                                            ]?.quantity || 0) -
                                              (bundle?.ledger?.reserved?.[
                                                editor.data.teamId + "|" + p.id
                                              ] || 0)) /
                                              1000
                                          : ""}
                                      </option>
                                    ))}
                                </select>
                              </Field>
                              <Field name="Quantity">
                                <input
                                  required
                                  type="text"
                                  inputMode="decimal"
                                  step="0.001"
                                  min="0.001"
                                  value={l.quantity}
                                  onChange={(e) =>
                                    setData(
                                      "lines",
                                      editor.data.data.lines.map(
                                        (x: Row, j: number) =>
                                          i === j
                                            ? { ...x, quantity: numericOnly(e.target.value, true) }
                                            : x,
                                      ),
                                    )
                                  }
                                />
                              </Field>
                              {editor.data.kind !== "damage" && (
                                <Field
                                  name={
                                    editor.data.kind === "sale"
                                      ? "Unit price"
                                      : editor.data.kind === "customer_refund"
                                        ? "Refund per unit"
                                        : editor.data.kind ===
                                              "supplier_return" ||
                                            editor.data.kind === "transfer"
                                          ? "Return price per unit"
                                          : "Purchase price per unit"
                                  }
                                >
                                  <input
                                    required
                                    type="text"
                                    inputMode="decimal"
                                    min="0"
                                    step="0.01"
                                    value={l.unitPrice || ""}
                                    onChange={(e) =>
                                      setData(
                                        "lines",
                                        editor.data.data.lines.map(
                                          (x: Row, j: number) =>
                                            i === j
                                              ? {
                                                  ...x,
                                                  unitPrice: numericOnly(e.target.value, true),
                                                }
                                              : x,
                                        ),
                                      )
                                    }
                                  />
                                </Field>
                              )}
                              {editor.data.kind === "sale" && (
                                <Field name="Cash received (optional)">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    min="0"
                                    step="0.01"
                                    placeholder="Blank = full amount"
                                    value={l.cash ?? ""}
                                    onChange={(e) =>
                                      setData(
                                        "lines",
                                        editor.data.data.lines.map(
                                          (x: Row, j: number) =>
                                            i === j
                                              ? { ...x, cash: numericOnly(e.target.value, true) }
                                              : x,
                                        ),
                                      )
                                    }
                                  />
                                </Field>
                              )}
                              <button
                                type="button"
                                aria-label="Remove product line"
                                className="inc-btn"
                                disabled={
                                  lockedLines && editor.data.data.lines.length <= 1
                                }
                                onClick={() =>
                                  setData(
                                    "lines",
                                    editor.data.data.lines.filter(
                                      (_: Row, j: number) => i !== j,
                                    ),
                                  )
                                }
                              >
                                <X size={14} />
                              </button>
                              {(() => {
                                const short = lineShortfalls[i];
                                const product = products.find((p) => p.id === l.productId);
                                const message =
                                  short !== null && short !== undefined
                                    ? short === 0
                                      ? "এই পণ্যটি এই স্প্রিন্টে কেনা হয়নি"
                                      : `এই পরিমাণ পণ্য আপনার পার্চেসে যোগ করা নেই — স্টকে আছে ${Number((short / 1000).toFixed(3))} টি`
                                    : purchaseSprint !== undefined &&
                                        product &&
                                        product.parentId !== purchaseSprint?.categoryId
                                      ? "এই তারিখের স্প্রিন্টের ক্যাটাগরির পণ্য নয় — ঠিক তারিখ বা পণ্য বেছে নিন"
                                      : lineError && lineError.productId === l.productId
                                        ? lineError.message
                                        : "";
                                return message ? (
                                  <p
                                    role="alert"
                                    style={{ gridColumn: "1 / -1", margin: 0, color: "#dc2626", fontSize: 13 }}
                                  >
                                    {message}
                                  </p>
                                ) : null;
                              })()}
                            </div>
                          ))}
                          {lockedLines ? (
                            <p className="inc-sub">
                              সংশোধনে শুধু এই এন্ট্রির পণ্যগুলোর পরিমাণ/দাম বদলানো যায়।
                              নতুন পণ্যের জন্য নতুন এন্ট্রি দিন।
                            </p>
                          ) : (
                            <button
                              type="button"
                              className="inc-btn"
                              onClick={() =>
                                setData("lines", [
                                  ...(editor.data.data.lines || []),
                                  {
                                    productId: "",
                                    quantity: "1",
                                    unitPrice: "",
                                    cash: "",
                                  },
                                ])
                              }
                            >
                              <Plus size={14} />
                              Add another product
                            </button>
                          )}
                        </div>
                      )}
                      {editor.data.kind === "transfer" && (
                        <Field name="Receiving team">
                          <select
                            required
                            value={editor.data.targetTeamId || ""}
                            onChange={(e) =>
                              setValue("targetTeamId", e.target.value)
                            }
                            disabled={editor.type === "correct"}
                          >
                            <option value="">Select team</option>
                            {(bundle?.transferTeams || bundle?.teams)
                              ?.filter((t: Row) => t.id !== editor.data.teamId)
                              .map((t: Row) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                          </select>
                        </Field>
                      )}
                      {editor.data.kind === "customer_refund" && (
                        <>
                          <Field name="Original sale">
                            <select
                              required
                              value={editor.data.data.sourceId || ""}
                              onChange={(e) =>
                                setData("sourceId", e.target.value)
                              }
                            >
                              <option value="">Select sale</option>
                              {bundle?.records
                                ?.filter(
                                  (r: Row) =>
                                    r.kind === "sale" &&
                                    r.status === "posted" &&
                                    r.teamId === editor.data.teamId,
                                )
                                .map((r: Row) => (
                                  <option key={r.id} value={r.id}>
                                    {r.date} •{" "}
                                    {r.data.lines
                                      ?.map((l: Row) =>
                                        productName(l.productId),
                                      )
                                      .join(", ")}{" "}
                                    ({r.id.slice(0, 6)})
                                  </option>
                                ))}
                            </select>
                          </Field>
                          <label className="inc-row">
                            <input
                              type="checkbox"
                              checked={editor.data.data.saleable !== false}
                              onChange={(e) =>
                                setData("saleable", e.target.checked)
                              }
                            />
                            Returned goods go back to saleable stock
                          </label>
                        </>
                      )}
                      {["sale", "insight"].includes(editor.data.kind) && (
                        <Field name="Area">
                          <select
                            required={editor.data.kind === "sale"}
                            value={editor.data.data.areaId || ""}
                            onChange={(e) => setData("areaId", e.target.value)}
                          >
                            <option value="">Select</option>
                            {areas.map((a: Row) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {["expense", "fund", "repayment", "cash_count"].includes(
                        editor.data.kind,
                      ) && (
                        <Field name="Amount (BDT)">
                          <input
                            required
                            type="text"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={editor.data.data.amount || ""}
                            onChange={(e) => setData("amount", numericOnly(e.target.value, true))}
                          />
                        </Field>
                      )}
                      {editor.data.kind === "sale" && (
                        <div className="inc-form-grid">
                          <Field name="Program day">
                            <input
                              readOnly
                              value={
                                Math.floor(
                                  (Date.parse(editor.data.date + "T00:00:00Z") -
                                    Date.parse(
                                      bundle?.program.startDate + "T00:00:00Z",
                                    )) /
                                    86400000,
                                ) + 1
                              }
                            />
                          </Field>
                          <Field name="Sales session">
                            <select
                              required={
                                !!bundle?.program.settings.sessionsRequired
                              }
                              value={editor.data.data.session || ""}
                              onChange={(e) =>
                                setData("session", e.target.value)
                              }
                            >
                              <option value="">Select / not applicable</option>
                              {(bundle?.program.settings.sessions || []).map(
                                (v: string) => (
                                  <option key={v}>{v}</option>
                                ),
                              )}
                            </select>
                          </Field>
                        </div>
                      )}
                      {editor.data.kind === "fund" && (
                        <>
                          <div className="inc-notice">
                            টিমকে যত টাকা দেওয়া হলো (মূলধন/বিনিয়োগ) সেটি এখানে এন্ট্রি দিন। কোন ধাপে দেওয়া
                            হলো তা নিচের “ধাপ” ঘরে লিখুন বা তালিকা থেকে বেছে নিন — Dashboard-এ ধাপ ও টিম
                            অনুযায়ী মোট দেখা যাবে। টিম টাকা ফেরত দিলে “Principal repayment” এন্ট্রি দিন।
                          </div>
                          <Field name="ধাপ / Funding round (e.g. ১ম ধাপ)">
                            <input
                              list="inc-fund-rounds"
                              placeholder="১ম ধাপ"
                              value={editor.data.data.round || ""}
                              onChange={(e) => setData("round", e.target.value)}
                            />
                            <datalist id="inc-fund-rounds">
                              {[
                                ...new Set([
                                  ...(bundle?.records || [])
                                    .filter((r: Row) => r.kind === "fund" && r.data.round)
                                    .map((r: Row) => String(r.data.round)),
                                  "১ম ধাপ",
                                  "২য় ধাপ",
                                  "৩য় ধাপ",
                                  "৪র্থ ধাপ",
                                ]),
                              ].map((v) => (
                                <option key={v} value={v} />
                              ))}
                            </datalist>
                          </Field>
                        </>
                      )}
                      {editor.data.kind === "expense" && (
                        <Field name="Expense type">
                          <select
                            required
                            value={editor.data.data.expenseType || ""}
                            onChange={(e) =>
                              setData("expenseType", e.target.value)
                            }
                          >
                            <option value="">Select</option>
                            {bundle?.program.settings.expenseTypes.map(
                              (s: string) => (
                                <option key={s}>{s}</option>
                              ),
                            )}
                          </select>
                        </Field>
                      )}
                      {editor.data.kind === "fgd" && (
                        <div className="inc-form-grid">
                          <FgdLines
                            title="Findings"
                            addLabel="Add finding"
                            placeholder="What did you learn?"
                            values={editor.data.data.findings}
                            onChange={(v) => setData("findings", v)}
                          />
                          <FgdLines
                            title="Next actions"
                            addLabel="Add action"
                            placeholder="What will the team do next?"
                            values={editor.data.data.actions}
                            onChange={(v) => setData("actions", v)}
                          />
                        </div>
                      )}
                      {editor.data.kind === "insight" &&
                        [
                          ["segment", "Best customer segment"],
                          ["objections", "Top objections"],
                          ["whyBought", "Why they bought"],
                          ["bestArea", "Best selling area"],
                        ].map(([key, title]) => (
                          <Field key={key} name={title}>
                            {["segment", "objections"].includes(key) &&
                            (
                              bundle?.program.settings[
                                key === "segment" ? "segments" : "objections"
                              ] || []
                            ).length > 0 ? (
                              <select
                                required
                                value={editor.data.data[key] || ""}
                                onChange={(e) => setData(key, e.target.value)}
                              >
                                <option value="">Select</option>
                                {bundle?.program.settings[
                                  key === "segment" ? "segments" : "objections"
                                ].map((v: string) => (
                                  <option key={v}>{v}</option>
                                ))}
                              </select>
                            ) : (
                              <textarea
                                required={
                                  key !== "whyBought" ||
                                  !!bundle?.program.settings.whyBoughtRequired
                                }
                                value={editor.data.data[key] || ""}
                                onChange={(e) => setData(key, e.target.value)}
                              />
                            )}
                          </Field>
                        ))}
                      {editor.type === "record" && editor.data.kind === "transfer" && (
                        <div className="inc-notice" style={{ gridColumn: "1 / -1" }}>
                          <b>ভাউচার কেমন হবে:</b> একটি কাগজে হাতে লিখুন কোন কোন পণ্য দিচ্ছেন — প্রতিটি পণ্যের নাম/ভ্যারিয়েন্ট,
                          পরিমাণ ও দাম। গ্রহীতা টিম (যারা পণ্য নিচ্ছে) কাগজে স্বাক্ষর করবে। তারপর সেই কাগজের পরিষ্কার ছবি
                          তুলে নিচে আপলোড করুন।
                        </div>
                      )}
                      {FINANCIAL_KINDS.includes(editor.data.kind) && (
                        <Field
                          name={
                            editor.data.kind === "purchase"
                              ? "Purchase voucher / receipt (required)"
                              : editor.data.kind === "supplier_return"
                                ? "Merchant return voucher (required)"
                                : editor.data.kind === "transfer"
                                  ? editor.type === "record"
                                    ? "Signed product list photo (required)"
                                    : "Transfer voucher (signed product list)"
                                  : "Voucher / proof (optional)"
                          }
                        >
                          <FilePicker
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            label="Select photo or PDF"
                            required={
                              editor.type === "record" &&
                              ["purchase", "supplier_return", "transfer"].includes(editor.data.kind) &&
                              !editor.data.data.voucherId
                            }
                            uploaded={!!editor.data.data.voucherId}
                            viewHref={
                              editor.data.data.voucherId
                                ? `/api/incubation/files/${editor.data.data.voucherId}`
                                : undefined
                            }
                            onSelect={(f) => uploadEditor(f)}
                            onRemove={() => setData("voucherId", "")}
                          />
                        </Field>
                      )}
                      <Field name="Reason / explanation of cash difference">
                        <textarea
                          required={
                            student &&
                            editor.type === "record" &&
                            FINANCIAL_KINDS.includes(editor.data.kind) &&
                            isLate(editor.data.date)
                          }
                          minLength={3}
                          value={editor.data.data.reason || ""}
                          onChange={(e) => setData("reason", e.target.value)}
                        />
                      </Field>
                      <Field name="Note">
                        <textarea
                          value={editor.data.data.note || ""}
                          onChange={(e) => setData("note", e.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                  {editor.type === "record" && editor.data.kind === "transfer" && (
                    <label className="inc-row inc-notice" style={{ alignItems: "center", gap: 10, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        required
                        checked={editor.data.data.senderConfirmed === true}
                        onChange={(e) => setData("senderConfirmed", e.target.checked)}
                      />
                      <b>আমি নিশ্চিত করছি যে এখানে দেওয়া সব পণ্য ঠিক আছে এবং গ্রহীতা টিমকে বুঝিয়ে দিচ্ছি</b>
                    </label>
                  )}
                  {editor.type === "correct" && (
                    <>
                      {!quickEdit && (
                      <Field name="Why is a correction needed? (required)">
                        <textarea
                          required
                          minLength={3}
                          value={editor.data.reason}
                          onChange={(e) => setValue("reason", e.target.value)}
                        />
                      </Field>
                      )}
                      <label className="inc-row">
                        <input
                          type="checkbox"
                          checked={editor.data.void}
                          onChange={(e) => setValue("void", e.target.checked)}
                        />
                        {quickEdit
                          ? "Remove this entry (history is kept)"
                          : "Request to void this entry (history is kept)"}
                      </label>
                    </>
                  )}
                </>
              )}
              {editor.type === "review" && editor.data.reviewType === "accept_transfer" && (() => {
                const r = editor.original || {};
                const lines: Row[] = r.data?.lines || [];
                const total = lines.reduce(
                  (sum, l) => sum + Number(l.quantity || 0) * Number(l.unitPrice || 0),
                  0,
                );
                const open = r.status === "transfer_pending" && !editor.data.readOnly;
                const decision = (bundle?.history || []).find(
                  (h: Row) =>
                    h.entityId === r.id &&
                    ["accept_transfer", "review_late"].includes(h.action),
                );
                const steps = [
                  "পণ্যের তালিকা মিলিয়ে দেখুন",
                  "ভাউচারের ছবি দেখুন",
                  "সব বুঝে পেলে নিচের বক্সে টিক দিন",
                  "Accept চাপুন",
                ];
                const voucherUrl = r.data?.voucherId
                  ? `/api/incubation/files/${r.data.voucherId}`
                  : "";
                return (
                  <>
                    <p className="inc-sub" style={{ margin: "0 0 10px" }}>
                      প্রেরক টিম: <b>{anyTeamName(r.teamId)}</b> → গ্রহীতা টিম:{" "}
                      <b>{anyTeamName(r.targetTeamId)}</b>
                      <br />
                      {r.date} · পাঠিয়েছেন: {r.enteredByName || "—"} ·{" "}
                      <Badge value={r.status || ""} />
                    </p>
                    {open && (
                      <div className="inc-row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                        {steps.map((t, i) => (
                          <div className="inc-step" key={t} style={{ flex: "1 1 150px" }}>
                            <b>{["১", "২", "৩", "৪"][i]}</b>
                            <div>{t}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    <section className="inc-old">
                      <h3>১) পণ্যের তালিকা</h3>
                      <div className="inc-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>পণ্য</th>
                              <th>পরিমাণ</th>
                              <th>দাম (প্রতিটি)</th>
                              <th>মোট</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lines.map((l, i) => (
                              <tr key={i}>
                                <td>{productName(l.productId)}</td>
                                <td>{l.quantity}</td>
                                <td>{money(Number(l.unitPrice || 0) * 100)}</td>
                                <td>
                                  {money(Number(l.quantity || 0) * Number(l.unitPrice || 0) * 100)}
                                </td>
                              </tr>
                            ))}
                            <tr>
                              <td colSpan={3}>
                                <b>সর্বমোট</b>
                              </td>
                              <td>
                                <b>{money(total * 100)}</b>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      {r.data?.reason && (
                        <p className="inc-sub" style={{ marginTop: 8 }}>
                          কারণ: {r.data.reason}
                        </p>
                      )}
                      {r.data?.note && <p className="inc-sub">নোট: {r.data.note}</p>}
                    </section>
                    <section className="inc-old" style={{ marginTop: 12 }}>
                      <h3>২) ভাউচারের ছবি</h3>
                      {voucherUrl ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setVoucherZoom(true)}
                            title="বড় করে দেখুন"
                            style={{ border: 0, padding: 0, background: "none", cursor: "zoom-in" }}
                          >
                            <img
                              src={voucherUrl}
                              alt="Transfer voucher"
                              style={{ maxWidth: "100%", maxHeight: 260, borderRadius: 8, display: "block" }}
                            />
                          </button>
                          <a target="_blank" rel="noreferrer" href={voucherUrl}>
                            ছবিতে চাপ দিলে বড় হবে • নতুন ট্যাবে খুলুন
                          </a>
                          {voucherZoom && (
                            <div
                              role="dialog"
                              aria-label="Voucher"
                              onClick={() => setVoucherZoom(false)}
                              style={{
                                position: "fixed",
                                inset: 0,
                                zIndex: 1000,
                                background: "rgba(0,0,0,.85)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                padding: 16,
                                cursor: "zoom-out",
                              }}
                            >
                              <img
                                src={voucherUrl}
                                alt="Transfer voucher (large)"
                                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                              />
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="inc-sub">
                          এই পুরোনো ট্রান্সফারে কোনো ভাউচার নেই — পণ্য হাতে মিলিয়ে দেখুন।
                        </p>
                      )}
                    </section>
                    {open ? (
                      <>
                        {bundle?.manager && (
                          <div className="inc-notice" style={{ marginTop: 12 }}>
                            সাধারণত গ্রহীতা টিমের লিড নিজেই Accept করে; স্টাফের অনুমোদন লাগে না। লিড না পারলে
                            কেবল তখনই স্টাফ এখানে তার পক্ষে সিদ্ধান্ত দিতে পারে।
                          </div>
                        )}
                        <div className="inc-row" style={{ gap: 16, margin: "14px 0 6px", flexWrap: "wrap" }}>
                          <label className="inc-row" style={{ gap: 6 }}>
                            <input
                              type="radio"
                              name="transfer-decision"
                              checked={editor.data.approve}
                              onChange={() => setValue("approve", true)}
                            />
                            গ্রহণ করব (Accept)
                          </label>
                          <label className="inc-row" style={{ gap: 6 }}>
                            <input
                              type="radio"
                              name="transfer-decision"
                              checked={!editor.data.approve}
                              onChange={() => setValue("approve", false)}
                            />
                            গ্রহণ করব না (Decline)
                          </label>
                        </div>
                        {editor.data.approve ? (
                          <label
                            className="inc-row inc-notice"
                            style={{ alignItems: "center", gap: 10, cursor: "pointer" }}
                          >
                            <input
                              type="checkbox"
                              required
                              checked={editor.data.receiverConfirmed === true}
                              onChange={(e) => setValue("receiverConfirmed", e.target.checked)}
                            />
                            <b>৩) আমি এখানে থাকা সব পণ্য বুঝে পেয়েছি এবং সব কিছু ঠিক আছে</b>
                          </label>
                        ) : (
                          <Field name="কেন গ্রহণ করছেন না? (আবশ্যক)">
                            <textarea
                              required
                              minLength={3}
                              value={editor.data.reason}
                              onChange={(e) => setValue("reason", e.target.value)}
                            />
                          </Field>
                        )}
                      </>
                    ) : (
                      <p className="inc-sub" style={{ marginTop: 12 }}>
                        {r.status === "transfer_pending"
                          ? "গ্রহীতা টিমের লিডের সিদ্ধান্তের অপেক্ষায়।"
                          : decision
                            ? `সিদ্ধান্ত: ${decision.actorName} · ${stamp(decision.createdAt)}${decision.reason ? ` · ${decision.reason}` : ""}`
                            : `Status: ${r.status}`}
                        {r.status === "transfer_pending" && bundle?.manager && (
                          <>
                            <br />
                            <button
                              type="button"
                              className="inc-btn"
                              style={{ marginTop: 8 }}
                              onClick={() => setValue("readOnly", false)}
                            >
                              Decide on behalf of the receiving lead (only if needed)
                            </button>
                          </>
                        )}
                      </p>
                    )}
                  </>
                );
              })()}
              {editor.type === "review" && editor.data.reviewType !== "accept_transfer" && (
                <>
                  {editor.data.reviewType === "review_correction" && editor.data.requestedByName && (
                    <p className="inc-sub" style={{ margin: "0 0 10px" }}>
                      Requested by <b>{editor.data.requestedByName}</b>
                      {editor.data.createdAt && <> · {stamp(editor.data.createdAt)}</>}
                      <br />
                      Reason: {editor.data.requestReason}
                    </p>
                  )}
                  <div className="inc-form-grid">
                    <section className="inc-old">
                      <h3>Current / submitted values</h3>
                      <p>
                        {editor.original?.date} ·{" "}
                        {label(editor.original?.kind || "")}
                      </p>
                      <p className="inc-sub" style={{ margin: "2px 0 8px" }}>
                        Team: <b>{teamName(editor.original?.teamId)}</b>
                      </p>
                      <RecordSnapshot
                        record={editor.original}
                        products={products}
                        categories={categories}
                        compare={editor.data.comparison}
                      />
                    </section>
                    {editor.data.comparison && (
                      <section className="inc-old">
                        <h3>Proposed correction</h3>
                        <p className="inc-sub" style={{ margin: "2px 0 8px" }}>
                          হলুদ চিহ্নিত লাইনগুলো পরিবর্তন হয়েছে।
                        </p>
                        <RecordSnapshot
                          record={editor.data.comparison}
                          products={products}
                          categories={categories}
                          compare={editor.original}
                        />
                      </section>
                    )}
                  </div>
                  {correctionWarning && (
                    <div role="alert" className="inc-notice inc-error">
                      <b>অনুমোদনের আগে সতর্কতা:</b>
                      <ErrorText message={correctionWarning} />
                    </div>
                  )}
                  {(!student || editor.data.reviewType === "accept_transfer") &&
                  editor.data.status !== "approved" &&
                  editor.data.status !== "rejected" ? (
                    <>
                      <Field name="Decision">
                        <select
                          value={String(editor.data.approve)}
                          onChange={(e) =>
                            setValue("approve", e.target.value === "true")
                          }
                        >
                          <option value="true">Approve / accept</option>
                          <option value="false">Reject</option>
                        </select>
                      </Field>
                      <Field name="Review note">
                        <textarea
                          required
                          minLength={3}
                          value={editor.data.reason}
                          onChange={(e) => setValue("reason", e.target.value)}
                        />
                      </Field>
                    </>
                  ) : (
                    <p className="inc-sub">
                      Request status: <Badge value={editor.data.status || "pending"} />
                      {editor.data.reviewedAt && (
                        <>
                          {" "}
                          · {reviewerName(editor.data.reviewedBy)} · {stamp(editor.data.reviewedAt)}
                        </>
                      )}
                      {editor.data.reviewNote && (
                        <>
                          <br />
                          Review note: {editor.data.reviewNote}
                        </>
                      )}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="inc-modal-foot">
              <button
                type="button"
                className="inc-btn"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                Close
              </button>
              {!(
                editor.type === "review" &&
                ((student && editor.data.reviewType !== "accept_transfer") ||
                  editor.data.readOnly ||
                  ["approved", "rejected"].includes(editor.data.status) ||
                  (editor.data.reviewType === "accept_transfer" &&
                    editor.original?.status !== "transfer_pending"))
              ) && (
                <button
                  type="submit"
                  className={editor.type === "remove" ? "inc-btn danger" : "inc-btn primary"}
                  disabled={
                    busy ||
                    !confirmReady ||
                    ((editor.type === "record" || editor.type === "correct") && linesInvalid)
                  }
                >
                  {editor.type === "remove" ? <Trash2 size={16} /> : <Check size={16} />}
                  {busy
                    ? "Saving…"
                    : editor.type === "remove"
                      ? "Delete permanently"
                      : editor.type === "correct" && !bundle?.manager && !quickEdit
                        ? "Send request"
                        : editor.type === "review" && editor.data.reviewType === "accept_transfer"
                          ? editor.data.approve
                            ? "৪) Accept"
                            : "Decline"
                          : "Save"}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </>
  );
  const kpis = report ? (
    <div className="inc-kpis">
      {[
        {
          title: "Total sales · মোট বিক্রয়",
          value: report.totals.revenue,
          sub: "রিফান্ড বাদে নিট বিক্রয়মূল্য",
          icon: ChartNoAxesCombined,
        },
        {
          title: report.totals.netProfit < 0 ? "Net loss · নিট লস" : "Net profit · নিট লাভ",
          value: report.totals.netProfit,
          sub: "পণ্যের ক্রয়মূল্য, খরচ ও ড্যামেজ বাদ দিয়ে",
          icon: Wallet,
        },
        {
          title: "Stock value · স্টক ভ্যালু",
          value: report.totals.stockValue,
          sub: "হাতে থাকা পণ্যের ক্রয়মূল্য",
          icon: Package,
        },
        {
          title: "Cash in hand · হাতে ক্যাশ",
          value: report.totals.cash,
          sub: "সব টিমের হিসাব অনুযায়ী ক্যাশ",
          icon: Wallet,
        },
        {
          title: "Funding given · মোট দেওয়া টাকা",
          value: report.totals.funding,
          sub: "সব টিমকে দেওয়া মূলধন/বিনিয়োগ",
          icon: Wallet,
        },
        {
          title: "Repaid · ফেরত পাওয়া মূলধন",
          value: report.totals.principalReturned,
          sub: "টিমগুলো যে মূলধন ফেরত দিয়েছে",
          icon: Wallet,
        },
        {
          title: "Principal due · বাকি মূলধন",
          value: report.totals.principalOutstanding,
          sub: "দেওয়া টাকা − ফেরত পাওয়া টাকা",
          icon: Wallet,
        },
        {
          title: "Purchases · মোট ক্রয়",
          value: report.totals.purchases,
          sub: "পণ্য কেনা ও অন্য টিম থেকে নেওয়া",
          icon: Package,
        },
        {
          title: "Expenses · মোট খরচ",
          value: report.totals.expenses,
          sub: "যাতায়াত, প্রচার ইত্যাদি খরচ",
          icon: Wallet,
        },
        {
          title: "Gross profit · গ্রস লাভ",
          value: report.totals.grossProfit,
          sub: `বিক্রয় − বিক্রিত পণ্যের ক্রয়মূল্য (${money(report.totals.costOfSales)})`,
          icon: ChartNoAxesCombined,
        },
        {
          title: "Cash received · প্রাপ্ত ক্যাশ",
          value: report.totals.received,
          sub: `বিক্রয়ে বাকি/পার্থক্য: ${money(report.totals.variance)}`,
          icon: Wallet,
        },
        {
          title: "Damage · ড্যামেজ/ক্ষতি",
          value: report.totals.damage,
          sub: `রিফান্ড: ${money(report.totals.refunds)}`,
          icon: Package,
        },
      ].map((k, i) => (
        <div key={k.title} className={`inc-kpi ${i === 1 ? "feature" : ""}`}>
          <div className="inc-row inc-between">
            <label>{k.title}</label>
            <k.icon size={17} />
          </div>
          <strong className={k.value < 0 ? "inc-negative" : ""}>
            {money(k.value)}
          </strong>
          <small>{k.sub}</small>
        </div>
      ))}
    </div>
  ) : null;
  const today = todayDhaka();
  const categoryName = (id: string) =>
    categories.find((c: Row) => c.id === id)?.name || "—";
  const sprintOf = (teamId: string) => {
    const list = (bundle?.sprints || []).filter((s: Row) => s.teamId === teamId);
    return {
      current: list.find((s: Row) => s.startDate <= today && s.endDate >= today),
      next: list
        .filter((s: Row) => s.startDate > today)
        .sort((a: Row, b: Row) => a.startDate.localeCompare(b.startDate))[0],
    };
  };
  const fundingRounds = Object.entries(report?.fundingRounds || {}) as [
    string,
    Record<string, number>,
  ][];
  const canEnter = !!bundle?.manager && !isProgramLocked(bundle?.program?.status || "");
  const teamOverview =
    report && bundle?.teams?.length ? (
      <>
        <section className="inc-card" style={{ marginBottom: 18 }}>
          <div className="inc-row inc-between">
            <div>
              <h2 style={{ margin: 0 }}>Teams at a glance · টিম সামারি</h2>
              <p className="inc-sub" style={{ margin: "4px 0 0" }}>
                টিম লিডার, সদস্য, চলমান স্প্রিন্ট এবং প্রতিটি টিমের টাকার হিসাব এক জায়গায়।
              </p>
            </div>
            {canEnter && (
              <button className="inc-btn primary" onClick={() => newRecord("fund")}>
                <Plus size={15} /> টাকা দিন (Funding)
              </button>
            )}
          </div>
          <GridTable
            rows={report.summaries.map((s) => ({
              ...s,
              id: s.teamId,
              team: bundle.teams.find((t: Row) => t.id === s.teamId),
            }))}
            columns={[
              {
                title: "Team",
                render: (r) => (
                  <>
                    <b>{r.teamName}</b>
                    <br />
                    <small className="inc-sub">
                      {r.team?.batchName}
                      {r.team && !r.team.active ? " · বন্ধ (inactive)" : ""}
                    </small>
                  </>
                ),
              },
              {
                title: "Team lead · লিডার",
                render: (r) => {
                  const lead = r.team?.members?.find((m: Row) => m.isLead);
                  return lead ? (
                    <span className="inc-lead">
                      ★ {lead.name} <small>({lead.roll})</small>
                    </span>
                  ) : (
                    <span className="inc-negative">লিডার নেই</span>
                  );
                },
              },
              {
                title: "Members · সদস্য",
                render: (r) => (
                  <details>
                    <summary>{r.team?.members?.length || 0} জন</summary>
                    <small>
                      {(r.team?.members || [])
                        .map((m: Row) => `${m.name} (${m.roll})${m.isLead ? " ★" : ""}`)
                        .join(", ")}
                    </small>
                  </details>
                ),
              },
              {
                title: "Sprint · স্প্রিন্ট",
                render: (r) => {
                  const { current, next } = sprintOf(r.teamId);
                  return (
                    <>
                      {current ? (
                        <>
                          <b>{categoryName(current.categoryId)}</b>
                          <br />
                          <small className="inc-sub">
                            {current.startDate} — {current.endDate}
                          </small>
                        </>
                      ) : (
                        <span className="inc-sub">আজ কোনো স্প্রিন্ট নেই</span>
                      )}
                      {next && (
                        <>
                          <br />
                          <small className="inc-sub">
                            পরের: {categoryName(next.categoryId)} ({next.startDate})
                          </small>
                        </>
                      )}
                    </>
                  );
                },
              },
              { title: "Funding · দেওয়া টাকা", render: (r) => money(r.funding) },
              { title: "Sales · বিক্রয়", render: (r) => money(r.revenue) },
              { title: "Expenses · খরচ", render: (r) => money(r.expenses) },
              {
                title: "Profit/Loss · লাভ/লস",
                render: (r) => (
                  <b className={r.netProfit < 0 ? "inc-negative" : ""}>{money(r.netProfit)}</b>
                ),
              },
              { title: "Cash · ক্যাশ", render: (r) => money(r.cash) },
              { title: "Stock · স্টক", render: (r) => money(r.stockValue) },
              {
                title: "Principal due · বাকি মূলধন",
                render: (r) => money(r.principalOutstanding),
              },
              ...(canEnter
                ? [
                    {
                      title: "",
                      render: (r: Row) => (
                        <button
                          className="inc-btn"
                          disabled={r.team && !r.team.active}
                          onClick={() => newRecord("fund", r.teamId)}
                        >
                          <Plus size={14} /> টাকা দিন
                        </button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </section>
        <section className="inc-card" style={{ marginBottom: 18 }}>
          <h2 style={{ margin: 0 }}>Funding by round · ধাপ অনুযায়ী দেওয়া টাকা</h2>
          <p className="inc-sub" style={{ margin: "4px 0 12px" }}>
            Funding এন্ট্রির “ধাপ” ঘর অনুযায়ী কোন ধাপে কোন টিমকে কত টাকা দেওয়া হয়েছে।
          </p>
          {fundingRounds.length ? (
            <div className="inc-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ধাপ / Round</th>
                    {report.summaries.map((s) => (
                      <th key={s.teamId}>{s.teamName}</th>
                    ))}
                    <th>মোট</th>
                  </tr>
                </thead>
                <tbody>
                  {fundingRounds.map(([round, byTeam]) => (
                    <tr key={round}>
                      <td>
                        <b>{round === "—" ? "ধাপ লেখা নেই" : round}</b>
                      </td>
                      {report.summaries.map((s) => (
                        <td key={s.teamId}>{byTeam[s.teamId] ? money(byTeam[s.teamId]) : "—"}</td>
                      ))}
                      <td>
                        <b>{money(Object.values(byTeam).reduce((n, v) => n + v, 0))}</b>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <b>সর্বমোট</b>
                    </td>
                    {report.summaries.map((s) => (
                      <td key={s.teamId}>
                        <b>{money(s.funding)}</b>
                      </td>
                    ))}
                    <td>
                      <b>{money(report.totals.funding)}</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="এখনো কোনো টাকা দেওয়ার এন্ট্রি নেই">
              {canEnter
                ? "উপরের “টাকা দিন (Funding)” বাটন চাপুন, টিম ও টাকার পরিমাণ দিন এবং “ধাপ” ঘরে লিখুন কোন ধাপে দিলেন (যেমন ১ম ধাপ)।"
                : "শিক্ষক টাকা দেওয়ার এন্ট্রি দিলে এখানে দেখা যাবে।"}
            </Empty>
          )}
        </section>
      </>
    ) : null;
  if (student)
    return (
      <StudentWorkspace
        bundle={bundle}
        error={error}
        message={message}
        busy={busy}
        refresh={() => load()}
        onRecord={newRecord}
        onEdit={editRecord}
        onAccept={(r) =>
          setEditor({
            type: "review",
            original: r,
            data: {
              id: r.id,
              teamId: bundle?.member?.teamId,
              reviewType: "accept_transfer",
              approve: true,
              reason: "",
              data: {},
            },
          })
        }
        onField={fieldAction}
        fieldForm={fieldForm}
        setFieldForm={setFieldForm}
        onUpload={upload}
        onError={setError}
      >
        {editorUI}
      </StudentWorkspace>
    );
  return (
    <div className="inc">
      <header className="inc-head">
        <div className="inc-row inc-between">
          <div>
            <div className="inc-eyebrow">FIELD EXPERIENCE · REAL BUSINESS</div>
            <h1>{bundle?.program?.name || "Business Incubation"}</h1>
            <p className="inc-sub">
              {bundle?.program
                ? `${bundle.program.startDate} to ${bundle.program.endDate || "ongoing"} • ${bundle.member ? `${teamName(bundle.member.teamId)} — ${bundle.member.isLead ? "Team lead" : "Member"}` : "Program management and business insights"}`
                : "Build a team. Understand the market. Learn business by doing it."}
            </p>
          </div>
          <div className="inc-row">
            {programId ? (
              <>
                <button
                  className="inc-btn"
                  onClick={() => router.push("/dashboard/competitions")}
                >
                  <ArrowLeft size={15} />
                  Programs
                </button>
                {bundle?.program && <Badge value={bundle.program.status} />}
                <NotificationBell programId={programId} />
                {bundle?.manager && !isProgramLocked(bundle.program?.status || "") && (
                  <button className="inc-btn" onClick={() => setSheetOpen(true)}>
                    <Table2 size={16} /> Manage data
                  </button>
                )}
                <button
                  className="inc-btn"
                  disabled={busy || loading}
                  onClick={() => load()}
                  title="Refresh"
                >
                  <RefreshCw size={16} />
                </button>
              </>
            ) : (
              bundle?.manager && (
                <button
                  className="inc-btn"
                  onClick={() =>
                    setEditor({ type: "program", data: blankProgram() })
                  }
                >
                  <Plus size={17} />
                  New program
                </button>
              )
            )}
          </div>
        </div>
      </header>
      <div style={{ marginTop: 18 }}>{notices}</div>
      {loading && !bundle && (
        <div className="inc-kpis">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="inc-skeleton" />
          ))}
        </div>
      )}
      {!programId && bundle && (
        <>
          <div
            className="inc-row inc-between"
            style={{ margin: "25px 0 16px" }}
          >
            <h2>Your programs</h2>
            <span className="inc-sub">
              {bundle.programs?.length || 0} programs
            </span>
          </div>
          <div className="inc-grid">
            {bundle.programs?.map((p: Row) => (
              <button
                className="inc-program"
                key={p.id}
                onClick={() => choose(p.id)}
              >
                <div className="inc-row inc-between">
                  <span className="inc-icon">
                    <Sprout size={22} />
                  </span>
                  <Badge value={p.status} />
                </div>
                <h2>{p.name}</h2>
                <p className="inc-sub">
                  {p.description || "Teams, stock and business results in one place."}
                </p>
                <div className="inc-row inc-between" style={{ marginTop: 20 }}>
                  <small>
                    {p.batchNames.join(" · ")}
                    <br />
                    {p.startDate}
                  </small>
                  <ArrowUpRight size={22} />
                </div>
              </button>
            ))}
          </div>
          {!bundle.programs?.length && (
            <div className="inc-card">
              <Empty title="Start a new program here">
                {bundle.manager
                  ? "Create a program, then set its batches, teams and categories. No old data is imported."
                  : "Your batch's program will appear here once it starts."}
              </Empty>
            </div>
          )}
        </>
      )}
      {programId && bundle?.program && (
        <>
          <nav className="inc-tabs" aria-label="Business Incubation sections">
            {[
              ["overview", "Dashboard", ChartNoAxesCombined],
              ["entries", "Data sheets", Table2],
              ["field", "Field & GPS", MapPin],
              ["learning", "FGD & insights", BookOpen],
              ["reviews", "Requests", ClipboardCheck],
              ["reports", "Reports", FileText],
              ["reconcile", "Reconciliation", ClipboardCheck],
              ["history", "History", History],
              ...(bundle.manager ? [["setup", "Setup", Settings2]] : []),
            ].map(([key, title, Icon]: any) => (
              <button
                key={key}
                className={tab === key ? "active" : ""}
                onClick={() => setTab(key)}
              >
                <Icon size={16} />
                {title}
                {key === "reviews" && pending > 0 && (
                  <span className="inc-count">{pending}</span>
                )}
              </button>
            ))}
          </nav>
          {bundle.ledgerError && (
            <div style={{ marginBottom: 12 }}>
              <ErrorText
                message={`The accounts do not add up right now, so stock and totals are hidden: ${bundle.ledgerError} Fix the entry or sprint dates in Data sheets / Sprints.`}
              />
            </div>
          )}
          {bundle.program.status === "draft" && (
            <div className="inc-notice">
              This program is a draft. Set up teams, products and sprints, then
              activate it from Setup.
            </div>
          )}
          {tab === "overview" && (
            <>
              <MonitorPanel issues={bundle.monitor} />
              {filtersUI}
              {!reportError && (
                <>
                  {report?.productScope && (
                    <div className="inc-notice">
                      Product/category filters leave out expenses and funding that have no
                      product. Choose all categories to see full cash and net profit.
                    </div>
                  )}
                  {kpis}
                  {teamOverview}
                  <div className="inc-grid">
                    <section className="inc-card">
                      <div className="inc-row inc-between">
                        <h2>Sales trend</h2>
                        <span className="inc-sub">By day • BDT</span>
                      </div>
                      {report?.trend.length ? (
                        <div className="inc-chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={report.trend}>
                              <defs>
                                <linearGradient
                                  id="incRevenue"
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="1"
                                >
                                  <stop
                                    offset="0%"
                                    stopColor="#24876b"
                                    stopOpacity={0.28}
                                  />
                                  <stop
                                    offset="100%"
                                    stopColor="#24876b"
                                    stopOpacity={0}
                                  />
                                </linearGradient>
                              </defs>
                              <CartesianGrid
                                strokeDasharray="3 5"
                                vertical={false}
                                stroke="#e3ece5"
                              />
                              <XAxis
                                dataKey="date"
                                tick={{ fontSize: 10 }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                tick={{ fontSize: 10 }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <Tooltip />
                              <Area
                                isAnimationActive={false}
                                dataKey="revenue"
                                name="Sales"
                                stroke="#1a8564"
                                fill="url(#incRevenue)"
                                strokeWidth={3}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <Empty title="The chart appears once sales are recorded" />
                      )}
                    </section>
                    <section className="inc-card">
                      <h2>Team comparison</h2>
                      {report?.summaries.some((s) => s.revenue) ? (
                        <div className="inc-chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={report.summaries.map((s) => ({
                                name: s.teamName,
                                profit: s.netProfit / 100,
                              }))}
                            >
                              <CartesianGrid
                                strokeDasharray="3 5"
                                vertical={false}
                              />
                              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 10 }} />
                              <Tooltip />
                              <Bar
                                isAnimationActive={false}
                                dataKey="profit"
                                name="Net profit"
                                fill="#538d6d"
                                radius={[5, 5, 0, 0]}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <Empty title="Team results will appear here" />
                      )}
                    </section>
                  </div>
                  <div className="inc-grid" style={{ marginTop: 18 }}>
                    <section className="inc-card">
                      <h2>Current assignments</h2>
                      <div className="inc-timeline">
                        {bundle.sprints
                          .filter(
                            (s: Row) =>
                              s.startDate <= todayDhaka() &&
                              s.endDate >= todayDhaka(),
                          )
                          .map((s: Row) => (
                            <div className="inc-timeline-item" key={s.id}>
                              <h3>{teamName(s.teamId)}</h3>
                              <p>
                                {
                                  categories.find(
                                    (c: Row) => c.id === s.categoryId,
                                  )?.name
                                }
                              </p>
                              <small className="inc-sub">
                                {s.startDate} — {s.endDate}
                              </small>
                            </div>
                          ))}
                        {!bundle.sprints.length && (
                          <p className="inc-sub">
                            No sprints have been set yet.
                          </p>
                        )}
                      </div>
                    </section>
                    <section className="inc-card">
                      <h2>Accounts to watch</h2>
                      <div className="inc-steps">
                        <div className="inc-step">
                          <b>1</b>
                          <div>
                            Principal outstanding to the institution
                            <strong style={{ display: "block", marginTop: 5 }}>
                              {money(report?.totals.principalOutstanding || 0)}
                            </strong>
                          </div>
                        </div>
                        <div className="inc-step">
                          <b>2</b>
                          <div>
                            Sales value vs cash received
                            <strong style={{ display: "block", marginTop: 5 }}>
                              {money(report?.totals.variance || 0)}
                            </strong>
                          </div>
                        </div>
                        <div className="inc-step">
                          <b>3</b>
                          <div>
                            Requests waiting
                            <strong style={{ display: "block", marginTop: 5 }}>
                              {pending}
                            </strong>
                          </div>
                        </div>
                      </div>
                      <p className="inc-sub" style={{ marginTop: 20 }}>
                        After the principal is repaid, profit stays with the team. Cash
                        differences must be reconciled with a reason.
                      </p>
                    </section>
                  </div>
                </>
              )}
            </>
          )}
          {tab === "entries" && (
            <>
              {filtersUI}
              {exportButtons(sheet)}
              {bundle.manager && !isProgramLocked(bundle.program?.status || "") && (
                <div className="inc-card inc-row inc-between" style={{ marginBottom: 15 }}>
                  <div>
                    <h2 style={{ margin: 0 }}>Edit data like a spreadsheet</h2>
                    <p className="inc-sub" style={{ margin: "4px 0 0" }}>
                      Open every team-wise and individual sheet, edit cells, add or delete rows, and save in one go.
                    </p>
                  </div>
                  <button className="inc-btn primary" onClick={() => setSheetOpen(true)}>
                    <Table2 size={16} /> Manage data
                  </button>
                </div>
              )}
              <div className="inc-row inc-between" style={{ marginBottom: 16 }}>
                <h2>Entries and transactions</h2>
                {(!student || (bundle.member?.isLead && sheet !== "fund")) && (
                  <button
                    className="inc-btn primary"
                    disabled={!bundle.teams.length}
                    onClick={() =>
                      newRecord(
                        (FINANCIAL_KINDS.includes(sheet as RecordKind)
                          ? sheet
                          : "sale") as RecordKind,
                      )
                    }
                  >
                    <Plus size={16} />
                    New entry
                  </button>
                )}
              </div>
              <div className="inc-toolbar">
                {FINANCIAL_KINDS.map((k) => (
                  <button
                    key={k}
                    className={`inc-btn ${sheet === k ? "primary" : ""}`}
                    onClick={() => setSheet(k)}
                  >
                    {label(k)}
                  </button>
                ))}
                <button
                  className={`inc-btn ${sheet === "inventory" ? "primary" : ""}`}
                  onClick={() => setSheet("inventory")}
                >
                  Stock
                </button>
              </div>
              <div className="inc-row" style={{ marginBottom: 15 }}>
                <Search size={16} />
                <input
                  placeholder="Search product, team, date or note…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ maxWidth: 400 }}
                />
              </div>
              {sheet === "inventory" ? (
                <GridTable
                  rows={report?.inventory || []}
                  columns={[
                    { title: "Team", render: (r) => r.teamName },
                    { title: "Product", render: (r) => r.productName },
                    { title: "Unit", render: (r) => r.unit },
                    { title: "Bought", render: (r) => r.procured / 1000 },
                    { title: "Sold", render: (r) => r.sold / 1000 },
                    { title: "Returned", render: (r) => r.returned / 1000 },
                    { title: "Damaged", render: (r) => r.damaged / 1000 },
                    {
                      title: "Remaining",
                      render: (r) => <b>{r.quantity / 1000}</b>,
                    },
                    { title: "Value", render: (r) => money(r.value) },
                  ]}
                />
              ) : (
                recordsTable(
                  records.filter(
                    (r: Row) =>
                      r.kind === sheet &&
                      JSON.stringify({
                        ...r,
                        team: teamName(r.teamId),
                        products: r.data.lines?.map((l: Row) =>
                          productName(l.productId),
                        ),
                      })
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  ),
                )
              )}
            </>
          )}
          {tab === "learning" && (
            <>
              <div className="inc-row inc-between" style={{ marginBottom: 18 }}>
                <h2>Learning from the field</h2>
                <div className="inc-row">
                  <button
                    className="inc-btn primary"
                    onClick={() => newRecord("fgd")}
                  >
                    <Plus size={15} />
                    FGD
                  </button>
                  <button
                    className="inc-btn"
                    onClick={() => newRecord("insight")}
                  >
                    <Plus size={15} />
                    Market Insight
                  </button>
                </div>
              </div>
              {filtersUI}
              <Field name="FGD / insights by person">
                <select
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                >
                  <option value="">All members</option>
                  {Array.from(
                    new Map<string, string>(
                      (bundle.records as Row[])
                        .filter((r) => ["fgd", "insight"].includes(r.kind))
                        .map((r) => [r.enteredBy, r.enteredByName]),
                    ).entries(),
                  ).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              {exportButtons("learning")}
              <div className="inc-grid" style={{ marginTop: 16 }}>
                {records
                  .filter(
                    (r: Row) =>
                      ["fgd", "insight"].includes(r.kind) &&
                      (!personId || r.enteredBy === personId),
                  )
                  .map((r: Row) => (
                    <section className="inc-card" key={r.id}>
                      <div className="inc-row inc-between">
                        <h2>{label(r.kind)}</h2>
                        <span className="inc-sub">{r.date}</span>
                      </div>
                      <p className="inc-sub">
                        {teamName(r.teamId)} · {r.enteredByName}
                      </p>
                      {r.kind === "fgd" ? (
                        <div className="inc-form-grid">
                          <div>
                            <h3>Findings</h3>
                            {r.data.findings?.map((s: string, i: number) => (
                              <p key={i}>
                                {i + 1}. {s}
                              </p>
                            ))}
                          </div>
                          <div>
                            <h3>Next actions</h3>
                            {r.data.actions?.map((s: string, i: number) => (
                              <p key={i}>
                                {i + 1}. {s}
                              </p>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <dl>
                          {[
                            ["Best segment", r.data.segment],
                            ["Objections", r.data.objections],
                            ["Why they bought", r.data.whyBought],
                            ["Best area", r.data.bestArea],
                          ].map(([k, v]) => (
                            <div key={k}>
                              <dt className="inc-sub">{k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {(bundle.manager || r.enteredBy === bundle.actor.id) && (
                        <button
                          className="inc-btn"
                          style={{ marginTop: 12 }}
                          onClick={() => editRecord(r)}
                        >
                          Edit
                        </button>
                      )}
                    </section>
                  ))}
              </div>
              {!records.some((r: Row) =>
                ["fgd", "insight"].includes(r.kind),
              ) && <Empty title="No FGD or insight yet" />}
            </>
          )}
          {tab === "field" && (
            <>
              <FieldCorrectionEditor
                bundle={bundle}
                onSaved={() => load()}
                onError={setError}
              />
              {filtersUI}
              <Field name="Field work by person">
                <select
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                >
                  <option value="">All members</option>
                  {Array.from(
                    new Map<string, string>(
                      (bundle.fields as Row[]).map((f: Row) => [
                        f.userId,
                        f.userName,
                      ]),
                    ).entries(),
                  ).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              {exportButtons("field")}
              {inApp ? (
                <div className="inc-notice">
                  Your location is sent by the ASSDI Portal app every minute while you are
                  checked in, even with the screen locked.
                  {student && ownField && appTracking.status && !appTracking.status.active && (
                    <>
                      {" "}Tracking is not running in the app.{" "}
                      <button
                        type="button"
                        className="inc-btn"
                        disabled={busy}
                        onClick={() =>
                          resumeAppTracking({ incubationSessionId: ownField.id }).catch((e) =>
                            setError((e as Error).message),
                          )
                        }
                      >
                        Resume tracking
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="inc-notice">
                  On the website, GPS check-in/out and updates work only while this page is
                  open. Tracking with the phone locked needs the ASSDI Portal Android app
                  (লক স্ক্রিনে ট্র্যাকিংয়ের জন্য অ্যাপ লাগবে):{" "}
                  <Link href={APP_DOWNLOAD_PAGE}>download the app</Link>.
                </div>
              )}
              {!student && bundle.program?.competitionId && (
                <Link
                  className="inc-btn primary"
                  style={{ margin: "0 0 16px", display: "inline-flex" }}
                  href={`/dashboard/competitions/${bundle.program.competitionId}/live`}
                >
                  <MapPin size={16} /> Live map (লাইভ ম্যাপ)
                </Link>
              )}
              {student && (
                <section className="inc-card" style={{ marginBottom: 20 }}>
                  <div className="inc-row inc-between">
                    <h2>
                      {ownField ? "Your field session is running" : "Start field work"}
                    </h2>
                    {ownField && <Badge value="active" />}
                  </div>
                  <div className="inc-form-grid">
                    <Field
                      name={ownField ? "Return area" : "Work area"}
                    >
                      <select
                        value={fieldForm.areaId}
                        onChange={(e) =>
                          setFieldForm({ ...fieldForm, areaId: e.target.value })
                        }
                      >
                        <option value="">Select</option>
                        {areas
                          .map((a: Row) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                    {ownField && (
                      <Field name="Steps walked">
                        <input
                          type="text"
                          inputMode="numeric"
                          min="0"
                          max="200000"
                          value={fieldForm.steps}
                          onChange={(e) =>
                            setFieldForm({
                              ...fieldForm,
                              steps: numericOnly(e.target.value, false),
                            })
                          }
                        />
                      </Field>
                    )}
                  </div>
                  {!ownField && (
                    <div style={{ margin: "15px 0" }}>
                      <h3>Products carried</h3>
                      {fieldForm.carried.map((l: Row, i: number) => (
                        <div
                          className="inc-row"
                          style={{ marginTop: 10 }}
                          key={i}
                        >
                          <select
                            style={{ flex: 2 }}
                            value={l.productId}
                            onChange={(e) =>
                              setFieldForm({
                                ...fieldForm,
                                carried: fieldForm.carried.map(
                                  (x: Row, j: number) =>
                                    i === j
                                      ? { ...x, productId: e.target.value }
                                      : x,
                                ),
                              })
                            }
                          >
                            <option value="">Select product</option>
                            {selectableProducts(products, [l.productId, ...heldProductIds(bundle?.member?.teamId)]).map((p: Row) => (
                              <option key={p.id} value={p.id}>
                                {productOption(p)}
                              </option>
                            ))}
                          </select>
                          <input
                            style={{ flex: 1 }}
                            type="text"
                            inputMode="decimal"
                            min="0.001"
                            step="0.001"
                            value={l.quantity}
                            onChange={(e) =>
                              setFieldForm({
                                ...fieldForm,
                                carried: fieldForm.carried.map(
                                  (x: Row, j: number) =>
                                    i === j
                                      ? { ...x, quantity: numericOnly(e.target.value, true) }
                                      : x,
                                ),
                              })
                            }
                          />
                          <button
                            className="inc-btn"
                            onClick={() =>
                              setFieldForm({
                                ...fieldForm,
                                carried: fieldForm.carried.filter(
                                  (_: Row, j: number) => i !== j,
                                ),
                              })
                            }
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                      <button
                        className="inc-btn"
                        style={{ marginTop: 10 }}
                        onClick={() =>
                          setFieldForm({
                            ...fieldForm,
                            carried: [
                              ...fieldForm.carried,
                              { productId: "", quantity: "1" },
                            ],
                          })
                        }
                      >
                        <Plus size={15} />
                        Add product
                      </button>
                    </div>
                  )}
                  {ownField && (
                    <Field name="Pedometer proof (optional)">
                      <FilePicker
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        label="Select photo or PDF"
                        uploaded={!!fieldForm.proofId}
                        onSelect={async (f) => {
                          setBusy(true);
                          try {
                            const a = await upload(f, bundle.member.teamId);
                            setFieldForm({ ...fieldForm, proofId: a.id });
                          } catch (e) {
                            setError((e as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        onRemove={() =>
                          setFieldForm({ ...fieldForm, proofId: undefined })
                        }
                      />
                    </Field>
                  )}
                  <p className="inc-sub" style={{ margin: "12px 0 0" }}>
                    {"রাত ১১টায় অটোমেটিক চেক-আউট হয়ে যাবে (automatic check-out at 11 PM)."}
                  </p>
                  <button
                    className="inc-btn primary"
                    style={{ marginTop: 16 }}
                    disabled={busy || !fieldForm.areaId}
                    onClick={() =>
                      fieldAction(ownField ? "checkout" : "checkin")
                    }
                  >
                    <MapPin size={16} />
                    {busy
                      ? "Checking GPS and session…"
                      : ownField
                        ? "Check out"
                        : "Check in with GPS"}
                  </button>
                </section>
              )}
              <GridTable
                rows={bundle.fields.filter(
                  (f: Row) =>
                    (!personId || f.userId === personId) &&
                    (!filters.batchName ||
                      bundle.teams.some(
                        (t: Row) =>
                          t.id === f.teamId &&
                          t.batchName === filters.batchName,
                      )) &&
                    (!filters.areaId || f.startAreaId === filters.areaId) &&
                    (!filters.teamId || f.teamId === filters.teamId) &&
                    (!filters.from ||
                      todayDhaka(new Date(f.checkIn)) >= filters.from) &&
                    (!filters.to ||
                      todayDhaka(new Date(f.checkIn)) <= filters.to),
                )}
                columns={[
                  {
                    title: "Student",
                    render: (r) => (
                      <>
                        <b>{r.userName}</b>
                        <div className="inc-sub">{teamName(r.teamId)}</div>
                      </>
                    ),
                  },
                  { title: "Start", render: (r) => stamp(r.checkIn) },
                  {
                    title: "End / hours",
                    render: (r) =>
                      r.checkOut ? (
                        <>
                          {stamp(r.checkOut)}
                          {r.autoCheckout && <> <Badge value="auto_checkout" /></>}
                          <br />
                          {(
                            (Date.parse(r.checkOut) - Date.parse(r.checkIn)) /
                            3600000
                          ).toFixed(2)}{" "}
                          hours
                        </>
                      ) : (
                        <>
                          <Badge value="active" />
                          {bundle.manager && (
                            <button
                              className="inc-btn"
                              style={{ marginTop: 6 }}
                              disabled={busy}
                              onClick={async () => {
                                const reason = window.prompt(
                                  `Close ${r.userName}'s open field session now? Enter a reason (for example: forgot to check out):`,
                                );
                                if (!reason) return;
                                setBusy(true);
                                setError("");
                                try {
                                  const res = await fetch("/api/incubation/field", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      action: "field_force_checkout",
                                      programId,
                                      payload: { sessionId: r.id, reason },
                                    }),
                                  });
                                  const d = await res.json();
                                  if (!res.ok) throw Error(d.error);
                                  setMessage("Field session closed.");
                                  await load();
                                } catch (e) {
                                  setError((e as Error).message);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              Force check-out
                            </button>
                          )}
                        </>
                      ),
                  },
                  {
                    title: "Area",
                    render: (r) =>
                      areas.find((a: Row) => a.id === r.startAreaId)?.name ||
                      "—",
                  },
                  { title: "Steps", render: (r) => r.steps },
                  {
                    title: "Latest GPS",
                    render: (r) => {
                      const p = r.pings?.[0];
                      return p ? (
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}
                        >
                          {stamp(p.capturedAt)}
                          <br />
                          <small>
                            ±{p.accuracy}m{" "}
                            {Date.now() - Date.parse(p.capturedAt) > 600000
                              ? "• stale"
                              : ""}
                          </small>
                        </a>
                      ) : (
                        "—"
                      );
                    },
                  },
                  {
                    title: "History",
                    render: (r) => (
                      <button
                        className="inc-btn"
                        onClick={async () => {
                          try {
                            const resp = await fetch(
                                `/api/incubation/field?programId=${programId}&sessionId=${r.id}`,
                              ),
                              d = await resp.json();
                            if (!resp.ok) throw Error(d.error);
                            setPositionHistory(d.positions);
                          } catch (e) {
                            setError((e as Error).message);
                          }
                        }}
                      >
                        View
                      </button>
                    ),
                  },
                ]}
              />
              {positionHistory.length > 0 && (
                <section className="inc-card" style={{ marginTop: 16 }}>
                  <h2>Location history</h2>
                  <GridTable
                    rows={positionHistory}
                    columns={[
                      { title: "Time", render: (r) => stamp(r.capturedAt) },
                      {
                        title: "Location",
                        render: (r) => (
                          <a
                            href={`https://www.google.com/maps?q=${r.latitude},${r.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {r.latitude}, {r.longitude}
                          </a>
                        ),
                      },
                      { title: "Accuracy", render: (r) => `${r.accuracy} m` },
                    ]}
                  />
                </section>
              )}
            </>
          )}
          {tab === "reviews" && (
            <>
              <div className="inc-row" role="tablist" aria-label="Request status" style={{ gap: 8, flexWrap: "wrap", margin: "8px 0 14px" }}>
                {(
                  [
                    ["pending", "Pending"],
                    ["approved", "Approved"],
                    ["rejected", "Rejected"],
                  ] as const
                ).map(([key, title]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={reviewStatus === key}
                    className={`inc-btn ${reviewStatus === key ? "primary" : ""}`}
                    onClick={() => setReviewStatus(key)}
                  >
                    {title} ({reviewCounts[key]})
                  </button>
                ))}
              </div>
              {reviewStatus === "pending" && (
                <div className="inc-notice">
                  The current values stay in effect until approval. On approval,
                  stock and related accounts are checked again.
                </div>
              )}
              <h2>Correction requests</h2>
              <GridTable
                rows={bundle.corrections.filter((r: Row) => r.status === reviewStatus)}
                columns={[
                  {
                    title: "Team / entry",
                    render: (r) => {
                      const rec = bundle.records.find((x: Row) => x.id === r.recordId);
                      return (
                        <>
                          {teamName(rec?.teamId)}
                          <br />
                          <small>
                            {rec ? `${rec.date} · ${label(rec.kind)}` : r.recordId.slice(0, 8)}
                          </small>
                        </>
                      );
                    },
                  },
                  {
                    title: "Requested by",
                    render: (r) => (
                      <>
                        {r.requestedByName}
                        <br />
                        <small>{stamp(r.createdAt)}</small>
                      </>
                    ),
                  },
                  {
                    title: "Reason",
                    render: (r) => <div className="wrap">{r.reason}</div>,
                  },
                  ...(reviewStatus === "pending"
                    ? []
                    : [
                        {
                          title: "Review",
                          render: (r: Row) => (
                            <div className="wrap">
                              <Badge value={r.status} /> {reviewerName(r.reviewedBy)}
                              {r.reviewedAt && <small> · {stamp(r.reviewedAt)}</small>}
                              {r.reviewNote && (
                                <>
                                  <br />
                                  {r.reviewNote}
                                </>
                              )}
                            </div>
                          ),
                        },
                      ]),
                  {
                    title: "Compare / review",
                    render: (r) => (
                      <button
                        className="inc-btn"
                        onClick={() =>
                          setEditor({
                            type: "review",
                            original: r.before,
                            data: {
                              ...r,
                              reviewType: "review_correction",
                              requestReason: r.reason,
                              approve: true,
                              reason: "",
                              comparison: r.proposed,
                            },
                          })
                        }
                      >
                        {r.status === "pending" ? "Review" : "Details"}
                      </button>
                    ),
                  },
                ]}
              />
              <FieldCorrectionReviews
                bundle={bundle}
                status={reviewStatus}
                reviewerName={reviewerName}
                onSaved={() => load()}
                onError={setError}
              />
              {reviewStatus === "pending" && legacyLate.length > 0 && (
                <>
                  <h3 style={{ marginTop: 26 }}>Old late entries waiting</h3>
                  <p className="inc-sub">
                    Submitted before late approval was removed. Approve or reject each one.
                  </p>
                  <GridTable
                    rows={legacyLate}
                    columns={[
                      {
                        title: "Entry",
                        render: (r) => (
                          <>
                            <b>{teamName(r.teamId)}</b>
                            {r.targetTeamId && <> → {teamName(r.targetTeamId)}</>}
                            <br />
                            <small>
                              {r.date} · {label(r.kind)} · {r.enteredByName}
                            </small>
                          </>
                        ),
                      },
                      {
                        title: "Reason",
                        render: (r) => <div className="wrap">{r.data.reason || "—"}</div>,
                      },
                      {
                        title: "Review",
                        render: (r) => (
                          <button
                            className="inc-btn"
                            onClick={() =>
                              setEditor({
                                type: "review",
                                original: r,
                                data: {
                                  id: r.id,
                                  teamId: r.teamId,
                                  reviewType: "review_late",
                                  approve: true,
                                  reason: "",
                                  data: {},
                                },
                              })
                            }
                          >
                            Review
                          </button>
                        ),
                      },
                    ]}
                  />
                </>
              )}
              <h2 style={{ marginTop: 26 }}>Transfers</h2>
              <p className="inc-sub">
                Teams hand products over directly. The receiving team lead checks the product
                list and the signed voucher, then accepts or declines — no staff approval is needed.
              </p>
              <GridTable
                rows={bundle.records
                  .filter((r: Row) => r.kind === "transfer")
                  // Waiting transfers first, then the decided ones (newest first).
                  .sort(
                    (a: Row, b: Row) =>
                      Number(b.status === "transfer_pending") -
                      Number(a.status === "transfer_pending"),
                  )}
                columns={[
                  {
                    title: "Transfer",
                    render: (r) => (
                      <>
                        <b>{teamName(r.teamId)}</b> → <b>{teamName(r.targetTeamId)}</b>
                        <br />
                        <small>
                          {r.date} · {r.enteredByName}
                        </small>
                      </>
                    ),
                  },
                  {
                    title: "Products",
                    render: (r) => (
                      <div className="wrap">
                        {(r.data.lines || [])
                          .map((l: Row) => `${productName(l.productId)} × ${l.quantity}`)
                          .join(", ")}
                      </div>
                    ),
                  },
                  {
                    title: "Status",
                    render: (r) => (
                      <span className={`inc-status ${r.status}`}>
                        {TRANSFER_STATUS[r.status] || r.status}
                      </span>
                    ),
                  },
                  {
                    title: "Decision",
                    render: (r) => {
                      const h = transferDecision(r.id);
                      return h && r.status !== "transfer_pending" ? (
                        <div className="wrap">
                          {h.actorName}
                          <small> · {stamp(h.createdAt)}</small>
                          {h.reason && (
                            <>
                              <br />
                              {h.reason}
                            </>
                          )}
                        </div>
                      ) : (
                        "—"
                      );
                    },
                  },
                  {
                    title: "",
                    render: (r) => (
                      <button
                        className="inc-btn"
                        onClick={() =>
                          setEditor({
                            type: "review",
                            original: r,
                            data: {
                              id: r.id,
                              teamId: r.targetTeamId || r.teamId,
                              reviewType: "accept_transfer",
                              approve: true,
                              reason: "",
                              data: {},
                              // Staff only look; the receiving lead decides.
                              readOnly: true,
                            },
                          })
                        }
                      >
                        View
                      </button>
                    ),
                  },
                ]}
              />
            </>
          )}
          {tab === "reports" && (
            <>
              {bundle.manager && (
                <ResultsCard
                  published={bundle.results}
                  live={liveRanking}
                  busy={busy}
                  onPublish={(note) => act("publish_results", { note })}
                  onWithdraw={() => act("withdraw_results", {})}
                />
              )}
              {filtersUI}
              <Field name="Person — field work, FGD and insights only">
                <select
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                >
                  <option value="">All members</option>
                  {Array.from(
                    new Map<string, string>([
                      ...bundle.fields.map((f: Row) => [f.userId, f.userName]),
                      ...bundle.records
                        .filter((r: Row) => ["fgd", "insight"].includes(r.kind))
                        .map((r: Row) => [r.enteredBy, r.enteredByName]),
                    ] as [string, string][]),
                  ).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="inc-row inc-between" style={{ marginBottom: 18 }}>
                <h2>Business report</h2>
                <div className="inc-row">
                  <button
                    className="inc-btn"
                    disabled={busy || !!reportError}
                    onClick={() => download("xlsx")}
                  >
                    <Download size={15} />
                    Excel
                  </button>
                  <button
                    className="inc-btn primary"
                    disabled={busy || !!reportError}
                    onClick={() => download("pdf")}
                  >
                    <Download size={15} />
                    PDF
                  </button>
                </div>
              </div>
              {kpis}
              {!reportError && (
                <GridTable
                  rows={report?.summaries || []}
                  columns={[
                    { title: "Team", render: (r) => <b>{r.teamName}</b> },
                    { title: "Sales", render: (r) => money(r.revenue) },
                    { title: "Expenses", render: (r) => money(r.expenses) },
                    {
                      title: "Profit / loss",
                      render: (r) => (
                        <b className={r.netProfit < 0 ? "inc-negative" : ""}>
                          {money(r.netProfit)}
                        </b>
                      ),
                    },
                    { title: "Cash", render: (r) => money(r.cash) },
                    { title: "Stock", render: (r) => money(r.stockValue) },
                    {
                      title: "Principal outstanding",
                      render: (r) => money(r.principalOutstanding),
                    },
                    {
                      title: "Cash difference",
                      render: (r) => money(r.variance),
                    },
                  ]}
                />
              )}
              {bundle.manager && (
                <section className="inc-card" style={{ marginTop: 20 }}>
                  <h2>Share public report</h2>
                  <p className="inc-sub">
                    Publishing shows team results and charts. GPS, personal
                    details, vouchers and correction history are never public. Creating
                    a new link turns off the old one.
                  </p>
                  <div className="inc-row" style={{ margin: "15px 0" }}>
                    <button
                      className="inc-btn primary"
                      disabled={busy}
                      onClick={() => act("share", { enabled: true })}
                    >
                      <ExternalLink size={15} />
                      {bundle.program.publicEnabled
                        ? "Create new link"
                        : "Publish"}
                    </button>
                    {bundle.program.publicEnabled && (
                      <button
                        className="inc-btn danger"
                        disabled={busy}
                        onClick={() => act("share", { enabled: false })}
                      >
                        Turn off public link
                      </button>
                    )}
                  </div>
                  {share && (
                    <div className="inc-share">
                      <a href={share} target="_blank" rel="noreferrer">
                        {share}
                      </a>
                      <button
                        className="inc-btn"
                        style={{ marginLeft: 12 }}
                        onClick={() => navigator.clipboard.writeText(share)}
                      >
                        Copy
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
          {tab === "reconcile" && (
            <section className="inc-card">
              <h2>Reconciliation & actions</h2>
              <p className="inc-sub">
                Stock and profit are calculated from source records. A cash count is compared
                with the expected balance at that time.
              </p>
              <GridTable
                rows={reconciliation}
                columns={[
                  { title: "Team", render: (r) => r.team },
                  { title: "Check / action", render: (r) => r.issue },
                ]}
              />
            </section>
          )}
          {tab === "history" && (
            <GridTable
              rows={bundle.history}
              columns={[
                { title: "Time", render: (r) => stamp(r.createdAt) },
                { title: "Who", render: (r) => r.actorName },
                { title: "Action", render: (r) => r.action },
                {
                  title: "Reason",
                  render: (r) => <div className="wrap">{r.reason || "—"}</div>,
                },
                {
                  title: "Before / after",
                  render: (r) => (
                    <details>
                      <summary>View changes</summary>
                      <div
                        style={{
                          whiteSpace: "pre-wrap",
                          maxWidth: 460,
                          fontSize: 11,
                        }}
                      >
                        <b>Before:</b>
                        <pre>{JSON.stringify(r.before, null, 2)}</pre>
                        <b>After:</b>
                        <pre>{JSON.stringify(r.after, null, 2)}</pre>
                      </div>
                    </details>
                  ),
                },
              ]}
            />
          )}
          {tab === "setup" && bundle.manager && (
            <div className="inc-grid">
              <section className="inc-card">
                <div className="inc-row inc-between">
                  <h2>Program and rules</h2>
                  <button
                    className="inc-btn danger"
                    disabled={busy}
                    onClick={async () => {
                      const typed = window.prompt(
                        `Delete "${bundle.program.name}"?

It will disappear for everyone (students, staff and the public link). Its records stay in the database history.

Type the program name to confirm:`,
                      );
                      if (typed === null) return;
                      const reason = window.prompt("Reason for deleting (for example: created twice by mistake):");
                      if (!reason) return;
                      setBusy(true);
                      try {
                        await send("delete_program", { confirmName: typed, reason });
                        router.push("/dashboard/competitions");
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                    Delete program
                  </button>
                  <button
                    className="inc-btn"
                    onClick={() =>
                      setEditor({
                        type: "program",
                        data: {
                          ...bundle.program,
                          endDate: bundle.program.endDate || "",
                          settings: {
                            ...bundle.program.settings,
                            maxFieldHours:
                              bundle.program.settings.maxFieldHours ?? "",
                          },
                        },
                      })
                    }
                  >
                    <Settings2 size={15} />
                    Edit dates & rules
                  </button>
                </div>
                <p className="inc-sub">
                  Runs {bundle.program.startDate} to {bundle.program.endDate || "no end date"}. Students can add
                  entries only between these dates; after the end date it shows as Closing and only staff can
                  add or change data. Edit the dates here at any time.
                </p>
                <p>{bundle.program.description}</p>
                <p className="inc-sub">
                  Batches: {bundle.program.batchNames.join(" · ")}
                  <br />
                  Sprint: {bundle.program.settings.sprintDays} days
                  <br />
                  Max field time:{" "}
                  {bundle.program.settings.maxFieldHours ?? "Not set"}
                  <br />
                  Voucher: required for purchases and merchant returns · optional for transfers
                </p>
              </section>
              <section className="inc-card">
                <div className="inc-row inc-between">
                  <h2>Teams and members</h2>
                  <button
                    className="inc-btn primary"
                    onClick={() =>
                      setEditor({
                        type: "team",
                        data: {
                          name: "",
                          studentIds: [],
                          leadId: "",
                          active: true,
                        },
                      })
                    }
                  >
                    <Plus size={15} />
                    Add team
                  </button>
                </div>
                {bundle.teams.map((t: Row) => (
                  <div
                    className="inc-row inc-between"
                    style={{
                      padding: "12px 0",
                      borderBottom: "1px solid #e6eee8",
                    }}
                    key={t.id}
                  >
                    <div>
                      <b>{t.name}</b>
                      {!t.active && <span className="inc-sub"> · বন্ধ (inactive)</span>}
                      <p className="inc-sub" style={{ margin: "4px 0" }}>
                        {t.batchName} · {t.members.length} জন সদস্য
                      </p>
                      {t.members.find((m: Row) => m.isLead) ? (
                        <span className="inc-lead">
                          ★ Team lead: {t.members.find((m: Row) => m.isLead).name} (
                          {t.members.find((m: Row) => m.isLead).roll})
                        </span>
                      ) : (
                        <span className="inc-negative">টিম লিডার সেট করা নেই</span>
                      )}
                      <p className="inc-sub" style={{ margin: "4px 0 0" }}>
                        {sprintOf(t.id).current
                          ? `এখনকার স্প্রিন্ট: ${categoryName(sprintOf(t.id).current.categoryId)} (${sprintOf(t.id).current.startDate} — ${sprintOf(t.id).current.endDate})`
                          : "আজ কোনো স্প্রিন্ট নেই"}
                      </p>
                    </div>
                    <button
                      className="inc-btn"
                      onClick={() =>
                        setEditor({
                          type: "team",
                          data: {
                            id: t.id,
                            name: t.name,
                            batchName: t.batchName,
                            studentIds: t.members.map((m: Row) => m.studentId),
                            leadId: t.members.find((m: Row) => m.isLead)
                              ?.studentId,
                            active: t.active,
                          },
                        })
                      }
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </section>
              {(["category", "area"] as const).map((kind) => (
                <section className="inc-card" key={kind}>
                  <div className="inc-row inc-between">
                    <h2>{kind === "category" ? "Categories" : "Areas"}</h2>
                    <button
                      className="inc-btn"
                      onClick={() =>
                        setEditor({ type: "catalog", data: { kind, name: "" } })
                      }
                    >
                      <Plus size={15} />
                      Add
                    </button>
                  </div>
                  {(kind === "category" ? categories : areas).map((c: Row) => (
                    <div className="inc-cat-row" key={c.id}>
                      <span>
                        {c.name}
                        {kind === "category" && (
                          <small className="inc-sub">
                            {" "}
                            · {productGroups.filter((g) => g.categoryId === c.id).length} products
                          </small>
                        )}
                      </span>
                      <div className="inc-row">
                        <button
                          className="inc-btn"
                          onClick={() =>
                            setEditor({ type: "catalog", data: { id: c.id, kind, name: c.name } })
                          }
                        >
                          <Pencil size={14} /> Edit
                        </button>
                        <button
                          className="inc-btn danger"
                          aria-label={"Delete " + c.name}
                          onClick={() => openRemove(c)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {!(kind === "category" ? categories : areas).length && (
                    <p className="inc-sub">Nothing added yet.</p>
                  )}
                </section>
              ))}
              <section className="inc-card inc-cat-products">
                <div className="inc-row inc-between">
                  <h2>Products and variants</h2>
                  <button
                    className="inc-btn"
                    disabled={!categories.length}
                    title={categories.length ? "" : "Add a category first"}
                    onClick={() => openProduct()}
                  >
                    <Plus size={15} />
                    Add product
                  </button>
                </div>
                {categories.map((c: Row) => {
                  const groups = productGroups.filter((g) => g.categoryId === c.id);
                  if (!groups.length) return null;
                  return (
                    <div key={c.id} className="inc-cat-group">
                      <div className="inc-eyebrow">{c.name}</div>
                      {groups.map((g) => {
                        const head = g.base || g.rows[0];
                        return (
                          <div className="inc-cat-row" key={g.key}>
                            <div>
                              <span>{g.name}</span>
                              <small className="inc-sub"> · {head.unit}</small>
                              {g.variants.length > 0 && (
                                <div className="inc-cat-chips">
                                  {g.variants.map((v) => (
                                    <span className="inc-cat-chip" key={v.id}>
                                      {v.variant}
                                      {v.unit !== head.unit ? ` (${v.unit})` : ""}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="inc-row">
                              <button className="inc-btn" onClick={() => openProduct(g)}>
                                <Pencil size={14} /> Edit
                              </button>
                              <button
                                className="inc-btn danger"
                                aria-label={"Delete " + g.name}
                                onClick={() => openRemove(head, g)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                {!productGroups.length && <p className="inc-sub">No products yet.</p>}
              </section>
              <section className="inc-card">
                <div className="inc-row inc-between">
                  <h2>Category rotation</h2>
                  <button
                    className="inc-btn primary"
                    onClick={() =>
                      setEditor({
                        type: "sprint",
                        data: {
                          teamId: bundle.teams[0]?.id || "",
                          categoryId: "",
                          startDate: todayDhaka(),
                          endDate: "",
                        },
                      })
                    }
                  >
                    <Plus size={15} />
                    Add sprint
                  </button>
                </div>
                <div className="inc-timeline" style={{ marginTop: 20 }}>
                  {[...bundle.sprints]
                    .sort(
                      (a: Row, b: Row) =>
                        teamName(a.teamId).localeCompare(teamName(b.teamId)) ||
                        a.startDate.localeCompare(b.startDate),
                    )
                    .map((s: Row) => (
                    <div className="inc-timeline-item" key={s.id}>
                      <b>
                        {teamName(s.teamId)} → {categoryName(s.categoryId)}
                      </b>
                      <p className="inc-sub">
                        {s.startDate} — {s.endDate} ·{" "}
                        {s.startDate <= today && s.endDate >= today ? (
                          <b style={{ color: "#1a8564" }}>চলমান</b>
                        ) : s.startDate > today ? (
                          "আসছে"
                        ) : (
                          "শেষ"
                        )}
                      </p>
                      <button
                        className="inc-btn"
                        onClick={() =>
                          setEditor({ type: "sprint", data: { ...s } })
                        }
                      >
                        Edit
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </>
      )}
      {sheetOpen && bundle?.manager && (
        <DataSheetManager
          bundle={bundle}
          onClose={() => setSheetOpen(false)}
          onSave={async (payload) => {
            const out = await send("sheet_save", payload);
            await load();
            return out;
          }}
        />
      )}
      {editorUI}
    </div>
  );
}
