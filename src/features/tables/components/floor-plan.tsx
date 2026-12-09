"use client";

import { useRef, useState, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import { toast } from "sonner";
import {
  Archive, ArrowDownToLine, ArrowUpFromLine, Beer, ChefHat, Footprints, Loader2, Map as MapIcon, Pencil,
  Plus, RotateCw, Save, Trash2, Undo2, Users, Wallet, Bath, ConciergeBell, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { saveFloorPlanAction } from "../actions";
import {
  ELEMENT_INFO, ELEMENT_KINDS, GRID, PLAN_H, PLAN_W, tableSize,
  type ElementKind, type PlanElement, type PlanTable, type TableShape,
} from "../floor-plan";
import { TABLE_STATUS_LABEL, type TableStatus } from "../status";
import { FlowLayer, KitchenSteam, useReducedMotion } from "./floor-plan-flows";

/** Short live badge floating over tables that need attention. */
const STATUS_BADGE: Partial<Record<string, { text: string; className: string }>> = {
  ordering: { text: "Ordering", className: "fill-info" },
  preparing: { text: "Cooking", className: "fill-warning" },
  food_ready: { text: "Ready!", className: "fill-warning" },
  bill_requested: { text: "Bill", className: "fill-primary" },
  payment_pending: { text: "Paying", className: "fill-primary" },
};
/** Statuses that pulse a halo around the table. */
const HALO = new Set(["ordering", "food_ready", "bill_requested", "payment_pending"]);
/** Live counters shown over the plan. */
const LIVE_GROUPS: { label: string; dot: string; statuses: string[] }[] = [
  { label: "Free", dot: "bg-success", statuses: ["available"] },
  { label: "Seated", dot: "bg-info", statuses: ["occupied", "ordering", "served"] },
  { label: "Cooking", dot: "bg-warning", statuses: ["preparing"] },
  { label: "Ready", dot: "bg-warning", statuses: ["food_ready"] },
  { label: "Bill", dot: "bg-primary", statuses: ["bill_requested", "payment_pending"] },
];

/** The part of the canvas the layout actually uses, so the live view isn't mostly empty floor. */
function contentBox(tables: PlanTable[], elements: PlanElement[]) {
  const boxes = [
    ...tables.map((t) => {
      const { w, h } = tableSize(t.shape, t.capacity);
      return { x: (t.x ?? 0) - 24, y: (t.y ?? 0) - 44, w: w + 48, h: h + 68 };
    }),
    ...elements.map((e) => ({ x: e.x, y: e.y, w: e.width, h: e.height })),
  ];
  if (boxes.length === 0) return { x: 0, y: 0, w: PLAN_W, h: PLAN_H };
  const pad = 36;
  const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const x1 = Math.min(PLAN_W, Math.max(...boxes.map((b) => b.x + b.w)) + pad);
  const y1 = Math.min(PLAN_H, Math.max(...boxes.map((b) => b.y + b.h)) + pad);
  return { x: x0, y: y0, w: Math.max(320, x1 - x0), h: Math.max(220, y1 - y0) };
}

/** Status colours as SVG fill/stroke classes (kept literal so Tailwind generates them). */
const STATUS_STYLE: Record<string, { fill: string; stroke: string }> = {
  available: { fill: "fill-success/15", stroke: "stroke-success" },
  occupied: { fill: "fill-info/20", stroke: "stroke-info" },
  ordering: { fill: "fill-info/20", stroke: "stroke-info" },
  preparing: { fill: "fill-warning/20", stroke: "stroke-warning" },
  food_ready: { fill: "fill-warning/25", stroke: "stroke-warning" },
  served: { fill: "fill-info/20", stroke: "stroke-info" },
  bill_requested: { fill: "fill-primary/20", stroke: "stroke-primary" },
  payment_pending: { fill: "fill-primary/20", stroke: "stroke-primary" },
  reserved: { fill: "fill-muted-foreground/15", stroke: "stroke-muted-foreground" },
  cleaning: { fill: "fill-muted-foreground/15", stroke: "stroke-muted-foreground" },
  disabled: { fill: "fill-muted/40", stroke: "stroke-border" },
};
const LEGEND: { label: string; dot: string }[] = [
  { label: "Available", dot: "bg-success" },
  { label: "Seated / served", dot: "bg-info" },
  { label: "Preparing / food ready", dot: "bg-warning" },
  { label: "Bill / payment", dot: "bg-primary" },
  { label: "Reserved / cleaning", dot: "bg-muted-foreground" },
];

const KIND_ICON: Partial<Record<ElementKind, LucideIcon>> = {
  kitchen: ChefHat,
  entrance: ArrowDownToLine,
  exit: ArrowUpFromLine,
  cashier: Wallet,
  bar: Beer,
  restroom: Bath,
  waiter_station: ConciergeBell,
  storage: Archive,
  stairs: Footprints,
};
const KIND_STYLE: Partial<Record<ElementKind, string>> = {
  kitchen: "fill-amber-100 stroke-amber-400/70 dark:fill-amber-500/15",
  entrance: "fill-emerald-50 stroke-emerald-400/70 dark:fill-emerald-500/15",
  exit: "fill-emerald-50 stroke-emerald-400/70 dark:fill-emerald-500/15",
  cashier: "fill-sky-50 stroke-sky-400/70 dark:fill-sky-500/15",
  bar: "fill-violet-50 stroke-violet-400/70 dark:fill-violet-500/15",
  restroom: "fill-cyan-50 stroke-cyan-400/70 dark:fill-cyan-500/15",
  waiter_station: "fill-orange-50 stroke-orange-400/70 dark:fill-orange-500/15",
  storage: "fill-stone-100 stroke-stone-400/70 dark:fill-stone-500/15",
  stairs: "fill-slate-100 stroke-slate-400/70 dark:fill-slate-500/15",
};

const snap = (v: number) => Math.round(v / (GRID / 2)) * (GRID / 2);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const newKey = () => crypto.randomUUID();

type Selection = { type: "table" | "element"; id: string } | null;
type Drag = {
  type: "table" | "element";
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
};

/** Starting layout offered on an empty plan; the manager adjusts or removes anything. */
function starterElements(): PlanElement[] {
  const make = (kind: ElementKind, x: number, y: number, w?: number, h?: number): PlanElement => ({
    key: newKey(), kind, label: ELEMENT_INFO[kind].name, x, y,
    width: w ?? ELEMENT_INFO[kind].w, height: h ?? ELEMENT_INFO[kind].h, rotation: 0,
  });
  return [
    make("kitchen", 900, 20, 280, 220),
    make("wall", 880, 20, 12, 220),
    make("restroom", 20, 20, 140, 120),
    make("entrance", 540, 748, 120, 40),
    make("cashier", 700, 680, 180, 60),
    make("waiter_station", 900, 280, 120, 60),
  ];
}

/**
 * Puts tables that aren't on the plan yet into the first free spots, row by row,
 * keeping clear of everything already placed. With `onlyId`, places just that table.
 */
type Box = { x: number; y: number; w: number; h: number };
function occupied(tables: PlanTable[], elements: PlanElement[]): Box[] {
  return [
    ...elements.map((e) => ({ x: e.x, y: e.y, w: e.width, h: e.height })),
    ...tables.filter((t) => t.x !== null && t.y !== null).map((t) => ({ x: t.x!, y: t.y!, ...size(t) })),
  ];
}
/** First free spot for a w x h box, scanning rows from the top-left; adds it to `boxes`. */
function freeSpot(boxes: Box[], w: number, h: number, gap = 30): { x: number; y: number } {
  const clear = (x: number, y: number) =>
    !boxes.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + b.h + gap && y + h + gap > b.y);
  for (let y = 40; y + h <= PLAN_H - 20; y += 20) {
    for (let x = 40; x + w <= PLAN_W - 20; x += 20) {
      if (clear(x, y)) {
        boxes.push({ x, y, w, h });
        return { x, y };
      }
    }
  }
  return { x: snap((PLAN_W - w) / 2), y: snap((PLAN_H - h) / 2) };
}
function placeUnplaced(tables: PlanTable[], elements: PlanElement[], onlyId?: string): PlanTable[] {
  const boxes = occupied(tables, elements);
  return tables.map((t) => {
    if (t.x !== null || (onlyId && t.id !== onlyId)) return t;
    const { w, h } = tableSize(t.shape, t.capacity);
    return { ...t, ...freeSpot(boxes, w, h) };
  });
}
const size = (t: PlanTable) => tableSize(t.shape, t.capacity);

function Chairs({ shape, w, h, seats, tone }: { shape: TableShape; w: number; h: number; seats: number; tone?: string }) {
  const n = Math.min(seats, 12);
  const chairs: { x: number; y: number }[] = [];
  if (shape === "round") {
    const r = w / 2 + 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      chairs.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r });
    }
  } else {
    // Long sides first, then the ends.
    const ends = shape === "rectangle" ? Math.min(2, Math.max(0, n - 4)) : n > 4 ? Math.min(2, n - 4) : 0;
    const sides = n - ends;
    const top = Math.ceil(sides / 2);
    const bottom = sides - top;
    for (let i = 0; i < top; i++) chairs.push({ x: (w * (i + 1)) / (top + 1), y: -12 });
    for (let i = 0; i < bottom; i++) chairs.push({ x: (w * (i + 1)) / (bottom + 1), y: h + 12 });
    if (ends >= 1) chairs.push({ x: -12, y: h / 2 });
    if (ends >= 2) chairs.push({ x: w + 12, y: h / 2 });
  }
  return (
    <g aria-hidden>
      {chairs.map((c, i) => (
        <g key={i}>
          <circle cx={c.x} cy={c.y} r={8} className="fill-white stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600" strokeWidth={1.5} />
          {tone && <circle cx={c.x} cy={c.y} r={6.5} className={tone} />}
        </g>
      ))}
    </g>
  );
}

export function FloorPlan({
  slug,
  branchId,
  canManage,
  tables,
  elements,
}: {
  slug: string;
  branchId: string;
  canManage: boolean;
  tables: PlanTable[];
  elements: PlanElement[];
}) {
  const [editing, setEditing] = useState(false);
  const [draftTables, setDraftTables] = useState<PlanTable[]>(tables);
  const [draftElements, setDraftElements] = useState<PlanElement[]>(elements);
  const [selected, setSelected] = useState<Selection>(null);
  const [pending, startTransition] = useTransition();
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  // Outside edit mode the plan always shows the latest saved data.
  const shownTables = editing ? draftTables : tables;
  const shownElements = editing ? draftElements : elements;
  const placed = shownTables.filter((t) => t.x !== null && t.y !== null);
  const unplaced = shownTables.filter((t) => t.x === null || t.y === null);
  const empty = placed.length === 0 && shownElements.length === 0;
  const reduced = useReducedMotion();
  const view = editing ? { x: 0, y: 0, w: PLAN_W, h: PLAN_H } : contentBox(placed, shownElements);
  const kitchenBusy = !editing && placed.some((t) => t.isEnabled && (t.status === "ordering" || t.status === "preparing"));

  const startEdit = (starter = false) => {
    const els = starter && elements.length === 0 ? starterElements() : elements;
    setDraftElements(els);
    setDraftTables(starter ? placeUnplaced(tables, els) : tables);
    setSelected(null);
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setSelected(null);
  };
  const save = () =>
    startTransition(async () => {
      const result = await saveFloorPlanAction(slug, branchId, {
        tables: draftTables.map((t) => ({ id: t.id, x: t.x, y: t.y, shape: t.shape, rotation: t.rotation })),
        elements: draftElements.map(({ kind, label, x, y, width, height, rotation }) => ({ kind, label, x, y, width, height, rotation })),
      });
      if (result.ok) {
        toast.success(result.message ?? "Floor plan saved.");
        setEditing(false);
        setSelected(null);
      } else toast.error(result.error);
    });

  // --- Pointer handling (edit mode) -----------------------------------------
  const toPlan = (e: ReactPointerEvent) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };
  const begin = (e: ReactPointerEvent, type: "table" | "element", id: string, mode: "move" | "resize") => {
    if (!editing) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toPlan(e);
    const t = type === "table" ? draftTables.find((x) => x.id === id) : null;
    const el = type === "element" ? draftElements.find((x) => x.key === id) : null;
    const box = t ? { x: t.x ?? 0, y: t.y ?? 0, ...size(t) } : el ? { x: el.x, y: el.y, w: el.width, h: el.height } : null;
    if (!box) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    drag.current = { type, id, mode, startX: p.x, startY: p.y, origX: box.x, origY: box.y, origW: box.w, origH: box.h };
    setSelected({ type, id });
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toPlan(e);
    const dx = p.x - d.startX;
    const dy = p.y - d.startY;
    if (d.mode === "move") {
      const x = clamp(snap(d.origX + dx), 0, PLAN_W - d.origW);
      const y = clamp(snap(d.origY + dy), 0, PLAN_H - d.origH);
      if (d.type === "table") setDraftTables((ts) => ts.map((t) => (t.id === d.id ? { ...t, x, y } : t)));
      else setDraftElements((es) => es.map((el) => (el.key === d.id ? { ...el, x, y } : el)));
    } else if (d.type === "element") {
      const width = clamp(snap(d.origW + dx), 10, PLAN_W - d.origX);
      const height = clamp(snap(d.origH + dy), 10, PLAN_H - d.origY);
      setDraftElements((es) => es.map((el) => (el.key === d.id ? { ...el, width, height } : el)));
    }
  };
  const end = (e: ReactPointerEvent) => {
    if (drag.current && svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    drag.current = null;
  };

  // --- Edit actions ------------------------------------------------------------
  const addElement = (kind: ElementKind) => {
    const info = ELEMENT_INFO[kind];
    const spot = freeSpot(occupied(draftTables, draftElements), info.w, info.h, kind === "wall" || kind === "window" ? 10 : 30);
    const el: PlanElement = { key: newKey(), kind, label: info.name, ...spot, width: info.w, height: info.h, rotation: 0 };
    setDraftElements((es) => [...es, el]);
    setSelected({ type: "element", id: el.key });
  };
  const placeTable = (id: string) => {
    setDraftTables((ts) => placeUnplaced(ts, draftElements, id));
    setSelected({ type: "table", id });
  };
  const placeAll = () => setDraftTables((ts) => placeUnplaced(ts, draftElements));
  const selTable = selected?.type === "table" ? draftTables.find((t) => t.id === selected.id) ?? null : null;
  const selElement = selected?.type === "element" ? draftElements.find((e) => e.key === selected.id) ?? null : null;
  const rotate = () => {
    if (selTable) {
      setDraftTables((ts) => ts.map((t) => (t.id === selTable.id ? { ...t, rotation: (t.rotation + 90) % 360 } : t)));
    } else if (selElement) {
      // Swap width and height so the item stays inside the floor.
      setDraftElements((es) =>
        es.map((el) =>
          el.key === selElement.key
            ? {
                ...el,
                width: Math.min(el.height, PLAN_W - el.x),
                height: Math.min(el.width, PLAN_H - el.y),
              }
            : el,
        ),
      );
    }
  };
  const remove = () => {
    if (selTable) setDraftTables((ts) => ts.map((t) => (t.id === selTable.id ? { ...t, x: null, y: null } : t)));
    if (selElement) setDraftElements((es) => es.filter((el) => el.key !== selElement.key));
    setSelected(null);
  };
  const setShape = (shape: TableShape) => {
    if (!selTable) return;
    setDraftTables((ts) =>
      ts.map((t) => {
        if (t.id !== selTable.id) return t;
        const s = tableSize(shape, t.capacity);
        return { ...t, shape, x: clamp(t.x ?? 0, 0, PLAN_W - s.w), y: clamp(t.y ?? 0, 0, PLAN_H - s.h) };
      }),
    );
  };

  return (
    <section aria-labelledby="floor-plan-title" className="mt-8 grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="floor-plan-title" className="flex items-center gap-2 text-sm font-semibold">
            <MapIcon className="text-muted-foreground size-4" /> Floor plan
          </h2>
          <p className="text-muted-foreground text-xs">
            {editing
              ? "Drag tables and items to move them. Drag the corner handle to resize an item."
              : "Live view of this branch. Table colours follow their status."}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {editing ? (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline">
                      <Plus /> Add item
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel>Rooms and counters</DropdownMenuLabel>
                    {ELEMENT_KINDS.filter((k) => !["wall", "window", "plant", "label"].includes(k)).map((k) => (
                      <DropdownMenuItem key={k} onSelect={() => addElement(k)}>
                        {ELEMENT_INFO[k].name}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Structure</DropdownMenuLabel>
                    {(["wall", "window", "plant", "label"] as const).map((k) => (
                      <DropdownMenuItem key={k} onSelect={() => addElement(k)}>
                        {ELEMENT_INFO[k].name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button size="sm" variant="ghost" onClick={cancel} disabled={pending}>
                  <Undo2 /> Cancel
                </Button>
                <Button size="sm" onClick={save} disabled={pending}>
                  {pending ? <Loader2 className="animate-spin" /> : <Save />} Save plan
                </Button>
              </>
            ) : (
              !empty && (
                <Button size="sm" variant="outline" onClick={() => startEdit()}>
                  <Pencil /> Edit layout
                </Button>
              )
            )}
          </div>
        )}
      </div>

      {editing && !selTable && !selElement && (
        <div className="bg-card text-muted-foreground flex min-h-12 items-center rounded-xl border px-3 py-2 text-sm">
          Tap a table or item to change its shape, name or size, rotate it, or remove it.
        </div>
      )}
      {editing && (selTable || selElement) && (
        <div className="bg-card flex min-h-12 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
          <span className="font-medium">{selTable ? selTable.label : ELEMENT_INFO[selElement!.kind].name}</span>
          {selElement && selElement.kind !== "wall" && selElement.kind !== "window" && selElement.kind !== "plant" && (
            <Input
              aria-label="Label shown on the plan"
              value={selElement.label}
              maxLength={40}
              onChange={(e) =>
                setDraftElements((es) => es.map((el) => (el.key === selElement.key ? { ...el, label: e.target.value } : el)))
              }
              className="h-8 w-48"
            />
          )}
          {selTable && (
            <div role="group" aria-label="Table shape" className="flex gap-1">
              {(["square", "round", "rectangle"] as const).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={selTable.shape === s ? "default" : "outline"}
                  aria-pressed={selTable.shape === s}
                  onClick={() => setShape(s)}
                  className="h-8 capitalize"
                >
                  {s === "rectangle" ? "Long" : s}
                </Button>
              ))}
            </div>
          )}
          <Button size="sm" variant="outline" className="h-8" onClick={rotate}>
            <RotateCw /> Rotate
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive h-8" onClick={remove}>
            <Trash2 /> {selTable ? "Take off plan" : "Remove"}
          </Button>
        </div>
      )}

      {empty && !editing ? (
        <div className="bg-card/50 grid place-items-center gap-3 rounded-2xl border border-dashed px-6 py-14 text-center">
          <MapIcon className="text-muted-foreground size-8" />
          <div>
            <p className="font-medium">No floor plan yet</p>
            <p className="text-muted-foreground mx-auto max-w-md text-sm">
              {canManage
                ? "Draw this branch's layout: where each table sits, the kitchen, entrance, cashier counter and more. Staff then see every table's live status on the map."
                : "A manager hasn't drawn this branch's layout yet."}
            </p>
          </div>
          {canManage && (
            <Button onClick={() => startEdit(true)}>
              <Plus /> Start a floor plan
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="relative overflow-hidden rounded-3xl border bg-gradient-to-br from-slate-50 via-white to-amber-50/40 shadow-sm dark:from-[#0b1220] dark:via-[#0d1526] dark:to-[#1a1408]">
            {!editing && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-black/5 px-3 py-2.5 dark:border-white/5">
                <span className="bg-background/80 text-foreground flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur">
                  <span className="relative flex size-2">
                    <span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-60" />
                    <span className="bg-success relative inline-flex size-2 rounded-full" />
                  </span>
                  Live
                </span>
                {LIVE_GROUPS.map((g) => {
                  const n = placed.filter((t) => t.isEnabled && g.statuses.includes(t.status)).length;
                  return (
                    <span
                      key={g.label}
                      className={cn(
                        "bg-background/70 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur tabular-nums",
                        n === 0 && "text-muted-foreground",
                      )}
                    >
                      <span className={cn("size-2 rounded-full", g.dot)} aria-hidden />
                      {n} {g.label}
                    </span>
                  );
                })}
              </div>
            )}
            <div className="overflow-x-auto">
            <svg
              ref={svgRef}
              viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`Floor plan with ${placed.length} table${placed.length === 1 ? "" : "s"}`}
              className={cn(
                "block w-full min-w-[640px] select-none",
                editing ? "h-[clamp(360px,48vw,540px)] touch-none" : "h-[clamp(260px,34vw,380px)]",
              )}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onPointerDown={() => editing && setSelected(null)}
            >
              <defs>
                <pattern id="plan-dots" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
                  <circle cx={GRID / 2} cy={GRID / 2} r={1.1} className="fill-slate-300 dark:fill-slate-700" />
                </pattern>
                <pattern id="plan-grid" width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
                  <rect width={GRID * 5} height={GRID * 5} fill="url(#plan-dots)" />
                  <path d={`M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}`} fill="none" className="stroke-slate-200/80 dark:stroke-slate-800/70" strokeWidth={1} />
                </pattern>
                <pattern id="plan-tiles" width={16} height={16} patternUnits="userSpaceOnUse">
                  <path d="M 16 0 L 0 0 0 16" fill="none" className="stroke-amber-600/15 dark:stroke-amber-300/10" strokeWidth={1} />
                </pattern>
                <filter id="plan-shadow" x="-30%" y="-30%" width="160%" height="170%">
                  <feDropShadow dx={0} dy={4} stdDeviation={5} floodOpacity={0.16} />
                </filter>
                <filter id="plan-glow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation={8} />
                </filter>
              </defs>
              {/* Floor: drawn past the view box so letterboxing never shows an edge. */}
              <rect x={-PLAN_W} y={-PLAN_H} width={PLAN_W * 3} height={PLAN_H * 3} fill="url(#plan-grid)" />
              {/* Room outline */}
              <rect
                x={view.x + 6}
                y={view.y + 6}
                width={view.w - 12}
                height={view.h - 12}
                rx={22}
                fill="none"
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={editing ? 4 : 3}
                strokeDasharray={editing ? "10 8" : undefined}
              />

              {shownElements.map((el) => {
                const isSel = editing && selected?.type === "element" && selected.id === el.key;
                const Icon = KIND_ICON[el.kind];
                const cx = el.x + el.width / 2;
                const cy = el.y + el.height / 2;
                const common = {
                  onPointerDown: (e: ReactPointerEvent) => begin(e, "element", el.key, "move"),
                  className: cn(editing && "cursor-move"),
                };
                let body;
                if (el.kind === "wall") {
                  body = <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={Math.min(el.width, el.height) / 2} className="fill-slate-700 dark:fill-slate-300" />;
                } else if (el.kind === "window") {
                  body = (
                    <g>
                      <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={3} className="fill-sky-100/80 stroke-sky-500 dark:fill-sky-950 dark:stroke-sky-400" strokeWidth={2} />
                      {el.width >= el.height ? (
                        <line x1={el.x} y1={cy} x2={el.x + el.width} y2={cy} className="stroke-sky-700 dark:stroke-sky-300" strokeWidth={1} />
                      ) : (
                        <line x1={cx} y1={el.y} x2={cx} y2={el.y + el.height} className="stroke-sky-700 dark:stroke-sky-300" strokeWidth={1} />
                      )}
                    </g>
                  );
                } else if (el.kind === "plant") {
                  body = (
                    <g filter="url(#plan-shadow)">
                      <ellipse cx={cx} cy={cy} rx={el.width / 2} ry={el.height / 2} className="fill-emerald-500/25 stroke-emerald-600/70" strokeWidth={1.5} />
                      <ellipse cx={cx - el.width * 0.12} cy={cy - el.height * 0.1} rx={el.width * 0.22} ry={el.height * 0.22} className="fill-emerald-500/40" />
                      <ellipse cx={cx + el.width * 0.14} cy={cy + el.height * 0.08} rx={el.width * 0.18} ry={el.height * 0.18} className="fill-emerald-600/40" />
                    </g>
                  );
                } else if (el.kind === "label") {
                  body = (
                    <g>
                      <rect x={el.x} y={el.y} width={el.width} height={el.height} fill="transparent" className={cn(editing && "stroke-sky-500/50")} strokeDasharray="4 4" />
                      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className="fill-foreground text-[18px] font-semibold">
                        {el.label}
                      </text>
                    </g>
                  );
                } else {
                  const small = Math.min(el.width, el.height);
                  const iconSize = Math.min(28, Math.max(14, small * 0.28));
                  const showText = Boolean(el.label) && el.width >= 60 && el.height >= 34;
                  // Icon above the name when there's room; otherwise just one of them.
                  const stacked = showText && el.height >= iconSize + 50;
                  const showIcon = Icon && (!showText || stacked);
                  body = (
                    <g>
                      {el.kind === "kitchen" && kitchenBusy && (
                        <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={16} className={cn("fill-amber-400/45 dark:fill-amber-500/20", !reduced && "animate-pulse")} filter="url(#plan-glow)" />
                      )}
                      <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={16} className={cn(KIND_STYLE[el.kind])} strokeWidth={1.5} filter="url(#plan-shadow)" />
                      {(el.kind === "kitchen" || el.kind === "restroom" || el.kind === "storage") && (
                        <rect x={el.x} y={el.y} width={el.width} height={el.height} rx={16} fill="url(#plan-tiles)" />
                      )}
                      {showIcon && <circle cx={cx} cy={stacked ? cy - 12 : cy} r={iconSize * 0.85} className="fill-white/90 stroke-black/5 dark:fill-slate-900/80 dark:stroke-white/10" />}
                      {el.kind === "kitchen" && kitchenBusy && <KitchenSteam el={el} reduced={reduced} />}
                      {showIcon && (
                        <Icon
                          x={cx - iconSize / 2}
                          y={stacked ? cy - iconSize / 2 - 12 : cy - iconSize / 2}
                          width={iconSize}
                          height={iconSize}
                          className="text-foreground/80"
                          aria-hidden
                        />
                      )}
                      {showText && (
                        <text
                          x={cx}
                          y={stacked ? cy - 12 + iconSize * 0.85 + 14 : cy}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className="fill-foreground text-[14px] font-semibold tracking-tight"
                        >
                          {el.label}
                        </text>
                      )}
                    </g>
                  );
                }
                return (
                  <g key={el.key} {...common}>
                    <title>{el.label || ELEMENT_INFO[el.kind].name}</title>
                    {body}
                    {isSel && (
                      <>
                        <rect x={el.x - 4} y={el.y - 4} width={el.width + 8} height={el.height + 8} rx={18} fill="none" className="stroke-primary" strokeWidth={2} strokeDasharray="6 4" />
                        <rect
                          x={el.x + el.width - 7}
                          y={el.y + el.height - 7}
                          width={14}
                          height={14}
                          rx={3}
                          className="fill-primary cursor-nwse-resize"
                          onPointerDown={(e) => begin(e, "element", el.key, "resize")}
                        >
                          <title>Drag to resize</title>
                        </rect>
                      </>
                    )}
                  </g>
                );
              })}

              {!editing && <FlowLayer tables={placed} elements={shownElements} reduced={reduced} />}

              {placed.map((t) => {
                const { w, h } = size(t);
                const style = STATUS_STYLE[t.isEnabled ? t.status : "disabled"] ?? STATUS_STYLE.available;
                const isSel = editing && selected?.type === "table" && selected.id === t.id;
                const status = TABLE_STATUS_LABEL[t.status as TableStatus] ?? t.status;
                const live = !editing && t.isEnabled;
                const badge = live ? STATUS_BADGE[t.status] : undefined;
                return (
                  <g
                    key={t.id}
                    transform={`translate(${t.x} ${t.y}) rotate(${t.rotation} ${w / 2} ${h / 2})`}
                    onPointerDown={(e) => begin(e, "table", t.id, "move")}
                    className={cn(editing && "cursor-move", !t.isEnabled && "opacity-50")}
                  >
                    <title>{`${t.label} · ${t.capacity} seats · ${t.isEnabled ? status : "Disabled"}`}</title>
                    {live && HALO.has(t.status) && !reduced &&
                      (t.shape === "round" ? (
                        <circle cx={w / 2} cy={h / 2} r={w / 2 + 6} fill="none" className={cn("plan-halo", style.stroke)} strokeWidth={4} />
                      ) : (
                        <rect x={-6} y={-6} width={w + 12} height={h + 12} rx={16} fill="none" className={cn("plan-halo", style.stroke)} strokeWidth={4} />
                      ))}
                    <Chairs shape={t.shape} w={w} h={h} seats={t.capacity} tone={live ? style.fill : undefined} />
                    <g filter="url(#plan-shadow)">
                      {t.shape === "round" ? (
                        <circle cx={w / 2} cy={h / 2} r={w / 2} className={cn("fill-white dark:fill-slate-900", style.stroke)} strokeWidth={2.5} />
                      ) : (
                        <rect width={w} height={h} rx={12} className={cn("fill-white dark:fill-slate-900", style.stroke)} strokeWidth={2.5} />
                      )}
                    </g>
                    {t.shape === "round" ? (
                      <circle cx={w / 2} cy={h / 2} r={w / 2 - 1.5} className={style.fill} />
                    ) : (
                      <rect x={1.5} y={1.5} width={w - 3} height={h - 3} rx={10.5} className={style.fill} />
                    )}
                    {live && t.status === "preparing" && (
                      <circle
                        cx={w / 2}
                        cy={h / 2}
                        r={Math.min(w, h) / 2 - 7}
                        fill="none"
                        className={cn("stroke-warning/70", !reduced && "plan-spin")}
                        strokeWidth={2}
                        strokeDasharray="5 7"
                      />
                    )}
                    <g transform={`rotate(${-t.rotation} ${w / 2} ${h / 2})`}>
                      <text x={w / 2} y={h / 2 - 7} textAnchor="middle" dominantBaseline="central" className="fill-foreground text-[16px] font-bold tracking-tight">
                        {t.label.replace(/^tables*/i, "T")}
                      </text>
                      <text x={w / 2} y={h / 2 + 11} textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground text-[10.5px] font-medium">
                        {t.capacity} seats
                      </text>
                      {badge && (
                        <g className={cn(!reduced && "plan-bob")}>
                          <rect x={w / 2 - 30} y={-42} width={60} height={20} rx={10} className={badge.className} filter="url(#plan-shadow)" />
                          <text x={w / 2} y={-32} textAnchor="middle" dominantBaseline="central" className="fill-white text-[11px] font-bold">
                            {badge.text}
                          </text>
                        </g>
                      )}
                    </g>
                    {isSel && (
                      <rect x={-18} y={-18} width={w + 36} height={h + 36} rx={18} fill="none" className="stroke-primary" strokeWidth={2} strokeDasharray="6 4" />
                    )}
                  </g>
                );
              })}
            </svg>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Table colours">
              {LEGEND.map((l) => (
                <li key={l.label} className="flex items-center gap-1.5">
                  <span className={cn("size-2.5 rounded-full", l.dot)} aria-hidden /> {l.label}
                </li>
              ))}
            </ul>
            {!editing && unplaced.length > 0 && (
              <p className="text-muted-foreground text-xs">
                {unplaced.length} table{unplaced.length === 1 ? " isn't" : "s aren't"} on the plan yet
                {canManage && (
                  <>
                    {" · "}
                    <button type="button" className="text-primary font-medium underline-offset-2 hover:underline" onClick={() => startEdit()}>
                      Place them
                    </button>
                  </>
                )}
              </p>
            )}
          </div>

          {editing && unplaced.length > 0 && (
            <div className="bg-card flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Users className="size-4" /> Not on the plan:
              </span>
              {unplaced.map((t) => (
                <Button key={t.id} size="sm" variant="outline" className="h-8" onClick={() => placeTable(t.id)}>
                  <Plus /> {t.label}
                </Button>
              ))}
              {unplaced.length > 1 && (
                <Button size="sm" variant="secondary" className="h-8" onClick={placeAll}>
                  Place all
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
