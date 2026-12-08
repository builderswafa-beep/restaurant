"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export type DonutSegment = {
  label: string;
  value: number;
  count?: number;
};

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export function DonutChart({
  data,
  currency,
  ariaLabel,
}: {
  data: DonutSegment[];
  currency: string;
  ariaLabel: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (data.length === 0) return null;

  const total = data.reduce((s, d) => s + d.value, 0);
  const safeTotal = total > 0 ? total : 1;

  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 60;
  const strokeW = 18;
  const circumference = 2 * Math.PI * r;

  const segments = data.reduce<
    Array<{
      label: string;
      value: number;
      count?: number;
      pct: number;
      dash: number;
      offset: number;
      midAngleRad: number;
      color: string;
    }>
  >((acc, d, i) => {
    const prevPct = acc.reduce((s, x) => s + x.pct, 0);
    const pct = d.value / safeTotal;
    const dash = Math.max(0, pct * circumference - 2);
    const offset = -prevPct * circumference;
    const midAngleRad = (prevPct + pct / 2) * 2 * Math.PI - Math.PI / 2;
    acc.push({
      ...d,
      pct,
      dash,
      offset,
      midAngleRad,
      color: PALETTE[i % PALETTE.length],
    });
    return acc;
  }, []);

  const active = hovered !== null ? segments[hovered] : null;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="flex flex-col items-center gap-5 sm:flex-row sm:items-center"
      onMouseLeave={() => setHovered(null)}
    >
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="size-full overflow-visible">
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.08"
            strokeWidth={strokeW}
          />
          {segments.map((seg, i) => {
            const isHovered = hovered === i;
            const dx = isHovered ? Math.cos(seg.midAngleRad) * 4 : 0;
            const dy = isHovered ? Math.sin(seg.midAngleRad) * 4 : 0;
            return (
              <motion.circle
                key={seg.label}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeW}
                strokeLinecap="round"
                strokeDasharray={`${seg.dash} ${circumference}`}
                strokeDashoffset={seg.offset}
                transform={`rotate(-90 ${cx} ${cy})`}
                initial={{ opacity: 0 }}
                animate={{
                  opacity: hovered !== null && !isHovered ? 0.5 : 1,
                  x: dx,
                  y: dy,
                }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="cursor-pointer outline-none"
                tabIndex={0}
                onMouseEnter={() => setHovered(i)}
                onFocus={() => setHovered(i)}
                onBlur={() => setHovered(null)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-muted-foreground max-w-24 truncate text-[11px] font-medium uppercase">
            {active ? active.label : "Total"}
          </span>
          <span className="tabular mt-0.5 text-sm font-semibold">
            {formatMoney(active ? active.value : total, currency)}
          </span>
        </div>
      </div>

      <div className="w-full min-w-0 flex-1 space-y-2">
        {segments.map((seg, i) => (
          <button
            key={seg.label}
            type="button"
            onMouseEnter={() => setHovered(i)}
            onFocus={() => setHovered(i)}
            onBlur={() => setHovered(null)}
            className={cn(
              "hover:bg-accent/60 focus-visible:ring-ring/50 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-sm transition-opacity outline-none focus-visible:ring-2",
              hovered !== null && hovered !== i ? "opacity-50" : "opacity-100",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: seg.color }}
              />
              <span className="truncate font-medium uppercase">{seg.label}</span>
              {seg.count !== undefined && (
                <span className="text-muted-foreground text-xs font-normal">({seg.count})</span>
              )}
            </span>
            <span className="tabular shrink-0 font-semibold">
              {formatMoney(seg.value, currency)}
            </span>
          </button>
        ))}
      </div>

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th>Method</th>
            <th>Count</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{d.count ?? ""}</td>
              <td>{formatMoney(d.value, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
