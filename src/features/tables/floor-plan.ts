import { z } from "zod";

/** The plan is drawn on a fixed 1200 x 800 unit canvas (matches the database checks). */
export const PLAN_W = 1200;
export const PLAN_H = 800;
export const GRID = 20;

export const TABLE_SHAPES = ["square", "round", "rectangle"] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const ELEMENT_KINDS = [
  "kitchen", "entrance", "exit", "cashier", "bar", "restroom", "waiter_station",
  "storage", "stairs", "wall", "window", "plant", "label",
] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** Name and starting size of each kind of plan item. */
export const ELEMENT_INFO: Record<ElementKind, { name: string; w: number; h: number }> = {
  kitchen: { name: "Kitchen", w: 280, h: 200 },
  entrance: { name: "Entrance", w: 120, h: 40 },
  exit: { name: "Exit", w: 100, h: 40 },
  cashier: { name: "Cashier counter", w: 160, h: 60 },
  bar: { name: "Bar counter", w: 240, h: 60 },
  restroom: { name: "Restrooms", w: 140, h: 120 },
  waiter_station: { name: "Waiter station", w: 100, h: 60 },
  storage: { name: "Storage", w: 120, h: 100 },
  stairs: { name: "Stairs", w: 100, h: 140 },
  wall: { name: "Wall", w: 200, h: 12 },
  window: { name: "Window", w: 160, h: 12 },
  plant: { name: "Plant", w: 40, h: 40 },
  label: { name: "Text label", w: 160, h: 40 },
};

export type PlanTable = {
  id: string;
  label: string;
  capacity: number;
  status: string;
  isEnabled: boolean;
  x: number | null;
  y: number | null;
  shape: TableShape;
  rotation: number;
  /** Dining area, for the area filter on the live plan. */
  areaId?: string | null;
};

export type PlanElement = {
  /** Client key; the server replaces the whole set on save. */
  key: string;
  kind: ElementKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

/** Drawn size of a table from its shape and seats. */
export function tableSize(shape: TableShape, capacity: number): { w: number; h: number } {
  if (shape === "rectangle") return { w: Math.min(260, Math.max(120, 40 + capacity * 20)), h: 70 };
  const side = capacity <= 2 ? 60 : capacity <= 4 ? 80 : capacity <= 6 ? 100 : 120;
  return { w: side, h: side };
}

const coord = (max: number) => z.number().min(0).max(max);
export const floorPlanSchema = z.object({
  tables: z
    .array(
      z
        .object({
          id: z.uuid(),
          x: coord(PLAN_W).nullable(),
          y: coord(PLAN_H).nullable(),
          shape: z.enum(TABLE_SHAPES),
          rotation: z.number().int().min(0).max(359),
        })
        .refine((t) => (t.x === null) === (t.y === null)),
    )
    .max(500),
  elements: z
    .array(
      z.object({
        kind: z.enum(ELEMENT_KINDS),
        label: z.string().trim().max(40),
        x: coord(PLAN_W),
        y: coord(PLAN_H),
        width: z.number().min(4).max(PLAN_W),
        height: z.number().min(4).max(PLAN_H),
        rotation: z.number().int().min(0).max(359),
      }),
    )
    .max(300),
});
export type FloorPlanInput = z.infer<typeof floorPlanSchema>;
