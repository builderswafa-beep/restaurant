"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export type BarChartDatum = {
  label: string;
  value: number;
  sublabel?: string;
};

export function BarChart({
  data,
  currency,
  ariaLabel,
}: {
  data: BarChartDatum[];
  currency: string;
  ariaLabel: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (data.length === 0) return null;

  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="space-y-2.5"
      onMouseLeave={() => setHovered(null)}
    >
      {data.map((d, i) => {
        const pct = Math.max(4, Math.round((d.value / maxVal) * 100));
        const dimmed = hovered !== null && hovered !== i;
        return (
          <div
            key={d.label}
            tabIndex={0}
            onMouseEnter={() => setHovered(i)}
            onFocus={() => setHovered(i)}
            onBlur={() => setHovered(null)}
            className={cn(
              "focus-visible:ring-ring/50 group rounded-lg px-2 py-1.5 transition-opacity duration-150 outline-none focus-visible:ring-2",
              dimmed ? "opacity-50" : "opacity-100",
            )}
          >
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium">
                {d.label}
                {d.sublabel && (
                  <span className="text-muted-foreground ml-1.5 text-xs font-normal">
                    {d.sublabel}
                  </span>
                )}
              </span>
              <span className="tabular shrink-0 font-semibold">
                {formatMoney(d.value, currency)}
              </span>
            </div>
            <div className="bg-muted/70 h-2 w-full overflow-hidden rounded-full">
              <motion.div
                className="h-full rounded-full"
                style={{
                  backgroundImage: "var(--accent-gradient)",
                  transformOrigin: "left center",
                }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: pct / 100 }}
                transition={{
                  duration: 0.65,
                  delay: i * 0.05,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </div>
          </div>
        );
      })}

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th>Item</th>
            <th>Value</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{formatMoney(d.value, currency)}</td>
              <td>{d.sublabel ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
