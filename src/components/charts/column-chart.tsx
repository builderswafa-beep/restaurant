"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export type ColumnDatum = { label: string; value: number };

/** Rounds up to a 1 / 2 / 2.5 / 5 × 10^n step so the axis reads cleanly. */
function niceStep(max: number, ticks: number) {
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/**
 * Vertical columns for one money series (e.g. revenue per hour). Rounded data
 * ends on the baseline, recessive grid, hover/focus tooltip per column, and a
 * screen-reader table with the same numbers.
 */
export function ColumnChart({
  data,
  currency,
  ariaLabel,
  height = 220,
}: {
  data: ColumnDatum[];
  currency: string;
  ariaLabel: string;
  height?: number;
}) {
  const reduce = useReducedMotion();
  const [hovered, setHovered] = useState<number | null>(null);
  if (data.length === 0) return null;

  const max = Math.max(...data.map((d) => d.value));
  const step = max > 0 ? niceStep(max, 4) : 1;
  const top = step * 4;
  const ticks = [4, 3, 2, 1, 0].map((i) => i * step);
  const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
  // Minor units -> major for the axis (₹, $, € all use 2 decimals here).
  const axis = (minor: number) => compact.format(minor / 100);

  return (
    <div className="flex gap-2" style={{ height }}>
      <div aria-hidden="true" className="text-muted-foreground tabular flex flex-col justify-between pb-6 text-right text-[11px]">
        {ticks.map((t) => (
          <span key={t} className="-translate-y-1/2 leading-none first:translate-y-0 last:translate-y-0">
            {axis(t)}
          </span>
        ))}
      </div>
      <div className="relative flex-1">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
          {ticks.map((t) => (
            <div key={t} className={cn("border-t", t === 0 ? "border-border" : "border-border/40 border-dashed")} />
          ))}
        </div>
        <div
          role="img"
          aria-label={ariaLabel}
          className="absolute inset-x-0 top-0 bottom-0 flex items-stretch gap-[2px]"
          onMouseLeave={() => setHovered(null)}
        >
          {data.map((d, i) => {
            const pct = top > 0 ? (d.value / top) * 100 : 0;
            const active = hovered === i;
            return (
              <div
                key={d.label}
                tabIndex={0}
                onMouseEnter={() => setHovered(i)}
                onFocus={() => setHovered(i)}
                onBlur={() => setHovered(null)}
                className="group relative flex min-w-0 flex-1 flex-col items-center outline-none"
                aria-label={`${d.label}: ${formatMoney(d.value, currency)}`}
              >
                <div className="relative flex w-full flex-1 items-end justify-center pb-0">
                  {active && (
                    <div className="bg-popover text-popover-foreground shadow-elev-2 pointer-events-none absolute z-10 rounded-lg border px-2.5 py-1.5 text-xs whitespace-nowrap"
                      style={{ bottom: `calc(${Math.max(pct, 2)}% + 8px)` }}
                    >
                      <span className="text-muted-foreground">{d.label}</span>{" "}
                      <span className="tabular font-semibold">{formatMoney(d.value, currency)}</span>
                    </div>
                  )}
                  <motion.div
                    className={cn(
                      "w-full max-w-6 rounded-t-[3px] transition-opacity duration-150",
                      hovered !== null && !active && "opacity-45",
                      "group-focus-visible:ring-ring/60 group-focus-visible:ring-2",
                    )}
                    style={{
                      height: `${d.value > 0 ? Math.max(pct, 1.5) : 0}%`,
                      backgroundColor: "var(--chart-1)",
                      transformOrigin: "bottom",
                    }}
                    initial={reduce ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.6, delay: i * 0.035, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
                <span className="text-muted-foreground mt-1.5 h-4.5 truncate text-[10px] leading-4.5 sm:text-[11px]">
                  {/* Label every other column when there are many, so labels never collide. */}
                  {data.length <= 8 || i % 2 === 0 ? d.label : ""}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th>Hour</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{formatMoney(d.value, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Running-total line for the revenue hero card, drawn in the primary colour on a light card. */
export function HeroSparkline({ values, ariaLabel }: { values: number[]; ariaLabel: string }) {
  const reduce = useReducedMotion();
  if (values.length < 2) return null;
  const w = 300;
  const h = 90;
  const pad = 6;
  const max = Math.max(...values) || 1;
  const pts = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (w - pad * 2),
    y: h - pad - (v / max) * (h - pad * 2),
  }));
  const line = pts.map((p, i) => `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full overflow-visible" role="img" aria-label={ariaLabel}>
      <defs>
        <linearGradient id="hero-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.14" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L ${last.x} ${h} L ${pts[0].x} ${h} Z`} fill="url(#hero-spark-fill)" />
      <line x1={pad} x2={w - pad} y1={h - pad} y2={h - pad} stroke="var(--border)" strokeWidth="1" />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
      />
      <circle cx={last.x} cy={last.y} r="4" fill="var(--card)" stroke="var(--primary)" strokeWidth="2" />
    </svg>
  );
}
