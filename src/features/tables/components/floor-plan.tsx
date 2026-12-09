"use client";

import { useRef, useState, useSyncExternalStore, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Archive, Armchair, ArrowDownToLine, ArrowUpFromLine, Beer, ChefHat, DoorClosed, Footprints, Gauge, Layers, Loader2,
  Map as MapIcon, Maximize2, Minimize2, Pencil, Plus, RotateCw, Save, Trash2, Trees, Undo2, UserRound, Users,
  UtensilsCrossed, Wallet, Bath, ConciergeBell, Wine, X, type LucideIcon,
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
import { SCENE_LEGEND, SCENE_STATUS, SceneDefs, pinToPhoto, SceneElement, SceneRoom, SceneTable } from "./floor-plan-scene";

/** Icon for a dining area, guessed from its name. */
function areaIcon(name: string): LucideIcon {
  const n = name.toLowerCase();
  if (/out|garden|terrace|patio|roof/.test(n)) return Trees;
  if (/private|vip|room|cabin/.test(n)) return DoorClosed;
  if (/bar|counter|lounge/.test(n)) return Wine;
  if (/kitchen/.test(n)) return ChefHat;
  return UtensilsCrossed;
}

/** Tracks whether the plan is shown full screen. */
function useFullscreen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      document.addEventListener("fullscreenchange", cb);
      return () => document.removeEventListener("fullscreenchange", cb);
    },
    () => Boolean(document.fullscreenElement),
    () => false,
  );
}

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

export function FloorPlan({
  slug,
  branchId,
  canManage,
  tables,
  elements,
  areas = [],
  onAddTable,
  onAddArea,
  onEditTable,
}: {
  slug: string;
  branchId: string;
  canManage: boolean;
  tables: PlanTable[];
  elements: PlanElement[];
  areas?: { id: string; name: string }[];
  onAddTable?: () => void;
  onAddArea?: () => void;
  onEditTable?: (tableId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftTables, setDraftTables] = useState<PlanTable[]>(tables);
  const [draftElements, setDraftElements] = useState<PlanElement[]>(elements);
  const [selected, setSelected] = useState<Selection>(null);
  const [pending, startTransition] = useTransition();
  const svgRef = useRef<SVGSVGElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const fullscreen = useFullscreen();
  const drag = useRef<Drag | null>(null);

  // Outside edit mode the plan always shows the latest saved data.
  const shownTables = editing ? draftTables : tables;
  const shownElements = editing ? draftElements : elements;
  const placed = shownTables.filter((t) => t.x !== null && t.y !== null);
  const unplaced = shownTables.filter((t) => t.x === null || t.y === null);
  const empty = placed.length === 0 && shownElements.length === 0;
  const reduced = useReducedMotion();
  const view = editing ? { x: 0, y: 0, w: PLAN_W, h: PLAN_H } : contentBox(placed, shownElements);
  // Live view: rooms that appear in the backdrop photo are labelled where the photo shows them.
  const sceneElements = editing ? shownElements : pinToPhoto(shownElements, view);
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

  const areaName = areaId ? areas.find((a) => a.id === areaId)?.name ?? "All areas" : "All areas";
  const inArea = (t: PlanTable) => !areaId || t.areaId === areaId;
  const liveTables = shownTables.filter((t) => t.isEnabled);
  const freeCount = liveTables.filter((t) => t.status === "available").length;
  const busyCount = liveTables.filter((t) => t.status !== "available").length;
  const occupancy = liveTables.length ? Math.round((busyCount / liveTables.length) * 100) : 0;
  const detailTable = !editing && detailId ? tables.find((t) => t.id === detailId) ?? null : null;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void sectionRef.current?.requestFullscreen?.();
  };

  return (
    <section
      ref={sectionRef}
      aria-labelledby="floor-plan-title"
      className={cn(
        "mt-8 grid gap-3 rounded-3xl border border-white/10 bg-[#101015] p-4 text-zinc-100 shadow-xl",
        fullscreen && "overflow-auto rounded-none",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-white/5 ring-1 ring-white/10">
            <Layers className="size-5" />
          </span>
          <div>
            <h2 id="floor-plan-title" className="text-lg font-semibold tracking-tight">
              Floor plan – {editing ? "Edit layout" : areaName}
            </h2>
            <p className="text-xs text-zinc-400">
              {editing
                ? "Drag tables and items to move them. Drag the corner handle to resize an item."
                : "Live view of this branch. Tap a table to see its details."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && editing && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10">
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
              <Button size="sm" variant="ghost" className="text-zinc-200 hover:bg-white/10" onClick={cancel} disabled={pending}>
                <Undo2 /> Cancel
              </Button>
              <Button size="sm" onClick={save} disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : <Save />} Save plan
              </Button>
            </>
          )}
          {canManage && !editing && !empty && (
            <Button size="sm" variant="outline" className="border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10" onClick={() => startEdit()}>
              <Pencil /> Edit layout
            </Button>
          )}
          {canManage && !editing && onAddTable && (
            <Button size="sm" onClick={onAddTable}>
              <Plus /> Add table
            </Button>
          )}
          {!empty && (
            <Button
              size="icon-sm"
              variant="ghost"
              className="text-zinc-300 hover:bg-white/10"
              aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize2 /> : <Maximize2 />}
            </Button>
          )}
        </div>
      </div>

      {editing && !selTable && !selElement && (
        <div className="flex min-h-12 items-center rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-zinc-300">
          Tap a table or item to change its shape, name or size, rotate it, or remove it.
        </div>
      )}
      {editing && (selTable || selElement) && (
        <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
          <span className="font-medium">{selTable ? selTable.label : ELEMENT_INFO[selElement!.kind].name}</span>
          {selElement && selElement.kind !== "wall" && selElement.kind !== "window" && selElement.kind !== "plant" && (
            <Input
              aria-label="Label shown on the plan"
              value={selElement.label}
              maxLength={40}
              onChange={(e) =>
                setDraftElements((es) => es.map((el) => (el.key === selElement.key ? { ...el, label: e.target.value } : el)))
              }
              className="h-8 w-48 border-white/15 bg-black/30 text-zinc-100"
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
                  className={cn("h-8 capitalize", selTable.shape !== s && "border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10")}
                >
                  {s === "rectangle" ? "Long" : s}
                </Button>
              ))}
            </div>
          )}
          <Button size="sm" variant="outline" className="h-8 border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10" onClick={rotate}>
            <RotateCw /> Rotate
          </Button>
          <Button size="sm" variant="ghost" className="h-8 text-red-400 hover:bg-white/10" onClick={remove}>
            <Trash2 /> {selTable ? "Take off plan" : "Remove"}
          </Button>
        </div>
      )}

      {empty && !editing ? (
        <div className="grid place-items-center gap-3 rounded-2xl border border-dashed border-white/15 px-6 py-14 text-center">
          <MapIcon className="size-8 text-zinc-400" />
          <div>
            <p className="font-medium">No floor plan yet</p>
            <p className="mx-auto max-w-md text-sm text-zinc-400">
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
          <div className={cn("grid gap-3", !editing && "lg:grid-cols-[180px_1fr]")}>
            {!editing && (
              <nav aria-label="Dining areas" className="flex gap-2 overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03] p-2 lg:flex-col">
                {[{ id: null as string | null, name: "All areas" }, ...areas].map((a) => {
                  const Icon = areaIcon(a.name);
                  const active = areaId === a.id;
                  return (
                    <button
                      key={a.id ?? "all"}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAreaId(a.id)}
                      className={cn(
                        "flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                        active ? "bg-primary text-primary-foreground shadow" : "text-zinc-300 hover:bg-white/5",
                      )}
                    >
                      <span className={cn("grid size-7 place-items-center rounded-lg", active ? "bg-white/20" : "bg-white/5")}>
                        <Icon className="size-4" />
                      </span>
                      <span className="truncate">{a.name}</span>
                    </button>
                  );
                })}
                {canManage && areas.length === 0 && onAddArea && (
                  <button
                    type="button"
                    onClick={onAddArea}
                    className="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-400 hover:bg-white/5"
                  >
                    <span className="grid size-7 place-items-center rounded-lg border border-dashed border-white/20">
                      <Plus className="size-4" />
                    </span>
                    Add an area
                  </button>
                )}
              </nav>
            )}

            <div className="relative overflow-x-auto rounded-2xl ring-1 ring-white/10">
              <svg
                ref={svgRef}
                viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={`Floor plan with ${placed.length} table${placed.length === 1 ? "" : "s"}`}
                className={cn(
                  "block w-full min-w-[640px] bg-[#0c0c10] select-none",
                  fullscreen ? "h-[calc(100vh-260px)]" : editing ? "h-[clamp(360px,48vw,540px)] touch-none" : "h-[clamp(280px,32vw,420px)]",
                  editing && "touch-none",
                )}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onPointerDown={() => {
                  if (editing) setSelected(null);
                  else setDetailId(null);
                }}
              >
                <SceneDefs />
                <SceneRoom x={view.x} y={view.y} w={view.w} h={view.h} decor={!editing} />

                {sceneElements.map((el) => {
                  const isSel = editing && selected?.type === "element" && selected.id === el.key;
                  return (
                    <g
                      key={el.key}
                      onPointerDown={(e: ReactPointerEvent) => begin(e, "element", el.key, "move")}
                      className={cn(editing && "cursor-move")}
                    >
                      <title>{el.label || ELEMENT_INFO[el.kind].name}</title>
                      <SceneElement el={el} Icon={KIND_ICON[el.kind]} live={!editing} />
                      {el.kind === "kitchen" && kitchenBusy && <KitchenSteam el={el} reduced={reduced} />}
                      {isSel && (
                        <>
                          <rect x={el.x - 4} y={el.y - 4} width={el.width + 8} height={el.height + 8} rx={10} fill="none" className="stroke-primary" strokeWidth={2} strokeDasharray="6 4" />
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

                {!editing && <FlowLayer tables={placed.filter(inArea)} elements={sceneElements} reduced={reduced} />}

                {placed.map((t) => {
                  const { w, h } = size(t);
                  const isSel = editing && selected?.type === "table" && selected.id === t.id;
                  const status = TABLE_STATUS_LABEL[t.status as TableStatus] ?? t.status;
                  const live = !editing && t.isEnabled;
                  const badge = live ? STATUS_BADGE[t.status] : undefined;
                  const dimmed = !editing && !inArea(t);
                  return (
                    <g
                      key={t.id}
                      transform={`translate(${t.x} ${t.y}) rotate(${t.rotation} ${w / 2} ${h / 2})`}
                      onPointerDown={(e) => {
                        if (editing) begin(e, "table", t.id, "move");
                        else {
                          e.stopPropagation();
                          setDetailId(t.id);
                        }
                      }}
                      className={cn(editing ? "cursor-move" : "cursor-pointer", (!t.isEnabled || dimmed) && "opacity-35")}
                    >
                      <title>{`${t.label} · ${t.capacity} seats · ${t.isEnabled ? status : "Disabled"}`}</title>
                      {live && HALO.has(t.status) && !reduced && !dimmed && (
                        <rect x={-8} y={-8} width={w + 16} height={h + 16} rx={t.shape === "round" ? w : 14} fill="none" stroke={(SCENE_STATUS[t.status] ?? SCENE_STATUS.available).color} className="plan-halo" strokeWidth={3} />
                      )}
                      <SceneTable
                        shape={t.shape}
                        w={w}
                        h={h}
                        seats={t.capacity}
                        status={t.isEnabled ? t.status : "disabled"}
                        label={t.label.replace(/^table\s*/i, "T")}
                        live={live}
                      />
                      {(detailId === t.id && !editing) && (
                        <rect x={-20} y={-20} width={w + 40} height={h + 40} rx={14} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray="6 4" />
                      )}
                      {badge && !dimmed && (
                        <g transform={`rotate(${-t.rotation} ${w / 2} ${h / 2})`}>
                          <g className={cn(!reduced && "plan-bob")}>
                            <rect x={w / 2 - 30} y={-44} width={60} height={20} rx={10} fill={(SCENE_STATUS[t.status] ?? SCENE_STATUS.available).color} filter="url(#sc-shadow)" />
                            <text x={w / 2} y={-34} textAnchor="middle" dominantBaseline="central" fill="#111" style={{ fontSize: 11, fontWeight: 700 }}>
                              {badge.text}
                            </text>
                          </g>
                        </g>
                      )}
                      {isSel && (
                        <rect x={-18} y={-18} width={w + 36} height={h + 36} rx={14} fill="none" className="stroke-primary" strokeWidth={2} strokeDasharray="6 4" />
                      )}
                    </g>
                  );
                })}
              </svg>

              {detailTable && (
                <div className="absolute bottom-3 left-3 z-10 w-64 rounded-2xl border border-white/10 bg-[#141419]/95 p-4 text-sm shadow-2xl backdrop-blur">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{detailTable.label}</p>
                      <p className="text-xs text-zinc-400">
                        {detailTable.capacity} seats
                        {detailTable.areaId ? ` · ${areas.find((a) => a.id === detailTable.areaId)?.name ?? ""}` : ""}
                      </p>
                    </div>
                    <button type="button" aria-label="Close details" className="rounded-md p-1 text-zinc-400 hover:bg-white/10" onClick={() => setDetailId(null)}>
                      <X className="size-4" />
                    </button>
                  </div>
                  <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/5 px-2.5 py-1 text-xs font-medium">
                    <span className="size-2 rounded-full" style={{ background: (SCENE_STATUS[detailTable.isEnabled ? detailTable.status : "disabled"] ?? SCENE_STATUS.available).color }} />
                    {detailTable.isEnabled ? TABLE_STATUS_LABEL[detailTable.status as TableStatus] ?? detailTable.status : "Disabled"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild size="sm" className="h-8">
                      <Link href={`/dashboard/${slug}/waiters`}>Open in Waiters</Link>
                    </Button>
                    {canManage && onEditTable && (
                      <Button size="sm" variant="outline" className="h-8 border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10" onClick={() => onEditTable(detailTable.id)}>
                        Edit table
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {editing && unplaced.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
              <span className="flex items-center gap-1.5 text-zinc-400">
                <Users className="size-4" /> Not on the plan:
              </span>
              {unplaced.map((t) => (
                <Button key={t.id} size="sm" variant="outline" className="h-8 border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10" onClick={() => placeTable(t.id)}>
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

          <div className="flex flex-wrap items-stretch justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-zinc-300" aria-label="Table colours">
                {SCENE_LEGEND.map((l) => (
                  <li key={l.label} className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full" style={{ background: l.color }} aria-hidden /> {l.label}
                  </li>
                ))}
              </ul>
              {!editing && unplaced.length > 0 && (
                <p className="text-xs text-zinc-400">
                  {unplaced.length} table{unplaced.length === 1 ? " isn't" : "s aren't"} on the plan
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
            {!editing && (
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:shrink-0">
                {[
                  { label: "Total tables", value: String(shownTables.length), Icon: Users, tone: "bg-violet-500/15 text-violet-300" },
                  { label: "Available", value: String(freeCount), Icon: Armchair, tone: "bg-emerald-500/15 text-emerald-300" },
                  { label: "Occupied", value: String(busyCount), Icon: UserRound, tone: "bg-orange-500/15 text-orange-300" },
                  { label: "Occupancy", value: `${occupancy}%`, Icon: Gauge, tone: "bg-sky-500/15 text-sky-300" },
                ].map((s) => (
                  <div key={s.label} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <span className={cn("grid size-9 place-items-center rounded-xl", s.tone)}>
                      <s.Icon className="size-4" />
                    </span>
                    <div>
                      <dd className="text-lg leading-none font-semibold tabular-nums">{s.value}</dd>
                      <dt className="mt-1 text-[11px] text-zinc-400">{s.label}</dt>
                    </div>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </>
      )}
    </section>
  );
}
