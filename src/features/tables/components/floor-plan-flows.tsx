"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { tableSize, type PlanElement, type PlanTable } from "../floor-plan";

/** True when the visitor asked the OS for less motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}

type Pt = { x: number; y: number };

/** What each live table status sends across the floor. */
const FLOW: Record<string, { to: "kitchen" | "cashier"; reverse?: boolean; tone: string; dot: string; label: string } | undefined> = {
  ordering: { to: "kitchen", tone: "stroke-info", dot: "fill-info", label: "Order going to the kitchen" },
  food_ready: { to: "kitchen", reverse: true, tone: "stroke-warning", dot: "fill-warning", label: "Food on its way to the table" },
  bill_requested: { to: "cashier", tone: "stroke-primary", dot: "fill-primary", label: "Bill requested at the counter" },
  payment_pending: { to: "cashier", tone: "stroke-primary", dot: "fill-primary", label: "Payment being settled" },
};

const centerOf = (el: PlanElement): Pt => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });

/** Gentle curve between two points so parallel flows don't overlap. */
function curve(a: Pt, b: Pt): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(90, len * 0.18);
  const cx = mx - (dy / len) * bend;
  const cy = my + (dx / len) * bend;
  return `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`;
}

/**
 * Animated service flows drawn from real table statuses: order tickets travel to the
 * kitchen, ready food travels back, and bill requests travel to the cashier counter.
 */
export function FlowLayer({
  tables,
  elements,
  reduced,
}: {
  tables: PlanTable[];
  elements: PlanElement[];
  reduced: boolean;
}) {
  const kitchen = elements.find((e) => e.kind === "kitchen");
  const cashier =
    elements.find((e) => e.kind === "cashier") ?? elements.find((e) => e.kind === "waiter_station") ?? elements.find((e) => e.kind === "bar");
  const anchors = { kitchen: kitchen && centerOf(kitchen), cashier: cashier && centerOf(cashier) };

  const flows = tables.flatMap((t) => {
    const flow = FLOW[t.isEnabled ? t.status : ""];
    const target = flow && anchors[flow.to];
    if (!flow || !target || t.x === null || t.y === null) return [];
    const { w, h } = tableSize(t.shape, t.capacity);
    const table = { x: t.x + w / 2, y: t.y + h / 2 };
    const [from, to] = flow.reverse ? [target, table] : [table, target];
    return [{ id: t.id, d: curve(from, to), ...flow }];
  });
  if (flows.length === 0) return null;

  return (
    <g aria-hidden className="pointer-events-none">
      {flows.map((f, i) => (
        <g key={f.id}>
          <title>{f.label}</title>
          <path d={f.d} fill="none" className={cn(f.tone, "opacity-20")} strokeWidth={10} strokeLinecap="round" />
          <path
            d={f.d}
            fill="none"
            className={cn(f.tone, "opacity-70", !reduced && "plan-flow-dash")}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray="2 12"
          />
          {!reduced &&
            [0, 1].map((k) => (
              <g key={k}>
                <circle r={11} className={cn(f.dot, "opacity-25")}>
                  <animateMotion dur="2.8s" begin={`${i * 0.35 + k * 1.4}s`} repeatCount="indefinite" path={f.d} />
                </circle>
                <circle r={6} className={cn(f.dot, "stroke-white dark:stroke-slate-900")} strokeWidth={2}>
                  <animateMotion dur="2.8s" begin={`${i * 0.35 + k * 1.4}s`} repeatCount="indefinite" path={f.d} />
                </circle>
              </g>
            ))}
        </g>
      ))}
    </g>
  );
}

/** Rising steam over the kitchen while orders are being cooked. */
export function KitchenSteam({ el, reduced }: { el: PlanElement; reduced: boolean }) {
  if (reduced) return null;
  const { x, y } = centerOf(el);
  const top = el.y + 10;
  return (
    <g aria-hidden className="pointer-events-none">
      {[-18, 0, 18].map((dx, i) => (
        <path
          key={dx}
          d={`M ${x + dx} ${Math.max(top + 30, y - 4)} c -8 -10 8 -18 0 -28 c -8 -10 8 -18 0 -26`}
          fill="none"
          className="plan-steam stroke-amber-500/70 dark:stroke-amber-300/70"
          style={{ animationDelay: `${i * 0.5}s` }}
          strokeWidth={3}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}
