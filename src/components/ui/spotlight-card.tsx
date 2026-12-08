"use client";

import type { PointerEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Purely visual glass/card wrapper that tracks pointer position (--mx/--my)
 * for a subtle warm spotlight glow and lift on hover/focus-visible.
 */
export function SpotlightCard({
  children,
  className,
  glass = true,
  interactive = true,
}: {
  children: ReactNode;
  className?: string;
  glass?: boolean;
  interactive?: boolean;
}) {
  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      className={cn(
        "group/spotlight relative overflow-hidden rounded-xl",
        glass ? "glass" : "bg-card border shadow-elev-1",
        interactive && "card-hover",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover/spotlight:opacity-100 group-focus-within/spotlight:opacity-100"
        style={{
          background:
            "radial-gradient(280px circle at var(--mx, 50%) var(--my, 50%), color-mix(in oklch, var(--primary) 13%, transparent), transparent 72%)",
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
