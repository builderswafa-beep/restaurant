import { cn } from "@/lib/utils";

/** DineOS wordmark. Product name is configurable later through platform settings. */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <span
        aria-hidden
        className="text-primary-foreground shadow-elev-1 grid size-8 shrink-0 place-items-center rounded-xl ring-1 ring-white/15"
        style={{ backgroundImage: "var(--accent-gradient)" }}
      >
        <svg viewBox="0 0 24 24" fill="none" className="size-4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 15h16" />
          <path d="M6 15a6 6 0 0 1 12 0" />
          <path d="M12 6v3" />
          <path d="M10 6h4" />
          <path d="M5 18.5h14" />
        </svg>
      </span>
      {!compact && <span className="font-display text-base font-semibold tracking-tight">DineOS</span>}
    </span>
  );
}
