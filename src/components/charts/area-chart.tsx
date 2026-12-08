"use client";

import { useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { formatMoney } from "@/lib/money";

export type AreaChartPoint = {
  label: string;
  value: number;
  sublabel?: string;
  previousValue?: number;
};

/**
 * Computes a smooth monotone cubic SVG path through points (Fritsch-Carlson).
 */
function monotonePath(pts: { x: number; y: number }[]): { line: string; area: string; baselineY: number } {
  if (pts.length === 0) return { line: "", area: "", baselineY: 0 };
  if (pts.length === 1) {
    const p = pts[0];
    return {
      line: `M ${p.x} ${p.y}`,
      area: `M ${p.x} ${p.y} L ${p.x} ${p.y} Z`,
      baselineY: p.y,
    };
  }

  const n = pts.length;
  const dxs: number[] = [];
  const dys: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    dxs.push(dx);
    dys.push(dy);
    slopes.push(dx === 0 ? 0 : dy / dx);
  }

  const tangents: number[] = [slopes[0]];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents.push(0);
    } else {
      tangents.push((slopes[i - 1] + slopes[i]) / 2);
    }
  }
  tangents.push(slopes[n - 2]);

  let line = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = dxs[i] / 3;
    const cp1x = pts[i].x + dx;
    const cp1y = pts[i].y + tangents[i] * dx;
    const cp2x = pts[i + 1].x - dx;
    const cp2y = pts[i + 1].y - tangents[i + 1] * dx;
    line += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }

  return { line, area: line, baselineY: 0 };
}

export function AreaChart({
  data,
  currency,
  ariaLabel,
  height = 240,
}: {
  data: AreaChartPoint[];
  currency: string;
  ariaLabel: string;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const gradId = useId();
  const lineGradId = useId();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (data.length === 0) return null;

  const padL = 12;
  const padR = 12;
  const padT = 18;
  const padB = 28;
  const innerW = Math.max(120, width - padL - padR);
  const innerH = Math.max(80, height - padT - padB);
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.previousValue ?? 0)),
  );

  const pts = data.map((d, i) => {
    const x = data.length === 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;
    const y = padT + innerH - (d.value / maxVal) * innerH;
    return { x, y };
  });

  const { line } = monotonePath(pts);
  const baseY = padT + innerH;
  const areaPath =
    pts.length === 1
      ? `${line} L ${pts[0].x.toFixed(2)} ${baseY} Z`
      : `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${baseY} L ${pts[0].x.toFixed(2)} ${baseY} Z`;

  const prevPts = data.some((d) => d.previousValue !== undefined)
    ? data.map((d, i) => {
        const x = data.length === 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;
        const y = padT + innerH - ((d.previousValue ?? 0) / maxVal) * innerH;
        return { x, y };
      })
    : null;
  const prevLine = prevPts ? monotonePath(prevPts).line : null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (data.length === 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveIdx((i) => (i === null ? 0 : Math.min(data.length - 1, i + 1)));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveIdx((i) => (i === null ? data.length - 1 : Math.max(0, i - 1)));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIdx(data.length - 1);
    } else if (e.key === "Escape") {
      setActiveIdx(null);
    }
  };

  const activePoint = activeIdx !== null ? data[activeIdx] : null;
  const activeCoord = activeIdx !== null ? pts[activeIdx] : null;
  const labelStep = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="img"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      onMouseLeave={() => setActiveIdx(null)}
      onBlur={() => setActiveIdx(null)}
      className="focus-visible:ring-ring/50 relative w-full rounded-lg outline-none focus-visible:ring-3"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible select-none"
        style={{ height }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-start)" stopOpacity="0.34" />
            <stop offset="65%" stopColor="var(--accent-end)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--accent-end)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={lineGradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--accent-start)" />
            <stop offset="100%" stopColor="var(--accent-end)" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {[0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <line
              key={t}
              x1={padL}
              x2={width - padR}
              y1={y}
              y2={y}
              stroke="currentColor"
              strokeOpacity="0.07"
              strokeDasharray="3 4"
            />
          );
        })}

        {/* Baseline */}
        <line
          x1={padL}
          x2={width - padR}
          y1={baseY}
          y2={baseY}
          stroke="currentColor"
          strokeOpacity="0.12"
        />

        {/* Previous period dashed line (when provided) */}
        {prevLine && (
          <path
            d={prevLine}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        )}

        {/* Area fill */}
        <motion.path
          d={areaPath}
          fill={`url(#${gradId})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.35, ease: "easeOut" }}
        />

        {/* Animated curve */}
        <motion.path
          d={line}
          fill="none"
          stroke={`url(#${lineGradId})`}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
        />

        {/* X-axis labels */}
        {data.map((d, i) => {
          if (i % labelStep !== 0 && i !== data.length - 1) return null;
          return (
            <text
              key={d.label}
              x={pts[i].x}
              y={height - 6}
              textAnchor="middle"
              className="fill-muted-foreground tabular text-[10px]"
            >
              {d.label.length > 5 ? d.label.slice(5) : d.label}
            </text>
          );
        })}

        {/* Active crosshair & glowing dot */}
        {activeCoord && (
          <g pointerEvents="none">
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={padT}
              y2={baseY}
              stroke="var(--primary)"
              strokeOpacity="0.4"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="8"
              fill="var(--primary)"
              fillOpacity="0.2"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="4"
              fill="var(--primary)"
              stroke="var(--card)"
              strokeWidth="2"
            />
          </g>
        )}

        {/* Invisible hover hit targets per data point */}
        {pts.map((p, i) => {
          const sliceW = data.length > 1 ? innerW / (data.length - 1) : innerW;
          return (
            <rect
              key={data[i].label}
              x={Math.max(padL, p.x - sliceW / 2)}
              y={padT}
              width={sliceW}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setActiveIdx(i)}
              onFocus={() => setActiveIdx(i)}
            />
          );
        })}
      </svg>

      {/* Glass tooltip */}
      {activePoint && activeCoord && (
        <div
          className="glass-strong pointer-events-none absolute top-2 z-20 min-w-36 rounded-xl px-3 py-2 text-xs shadow-elev-2"
          style={{
            left: `${Math.min(Math.max(activeCoord.x, 76), width - 156)}px`,
            transform: "translateX(-50%)",
          }}
        >
          <p className="text-muted-foreground font-medium">{activePoint.label}</p>
          <p className="tabular mt-0.5 text-sm font-semibold">
            {formatMoney(activePoint.value, currency)}
          </p>
          {activePoint.sublabel && (
            <p className="text-muted-foreground mt-0.5">{activePoint.sublabel}</p>
          )}
          {activePoint.previousValue !== undefined && (
            <p className="text-muted-foreground mt-0.5">
              Prev: {formatMoney(activePoint.previousValue, currency)}
            </p>
          )}
        </div>
      )}

      {/* Screen-reader data table */}
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Amount</th>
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
