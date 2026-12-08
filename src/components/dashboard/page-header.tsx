import type { ReactNode } from "react";
import { CountUp } from "@/components/ui/count-up";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="border-border/70 mb-6 flex flex-wrap items-end justify-between gap-4 border-b pb-5">
      <div className="min-w-0 space-y-1.5">
        {eyebrow && (
          <div className="text-primary/85 text-[11px] font-semibold tracking-[0.08em] uppercase">
            {eyebrow}
          </div>
        )}
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type StatTone = "default" | "success" | "warning" | "danger" | "info";

const TONE_ACCENT: Record<StatTone, string> = {
  default: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  info: "text-info",
};

const TONE_ICON_BG: Record<StatTone, string> = {
  default: "bg-primary/10 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/14 text-warning",
  danger: "bg-destructive/12 text-destructive",
  info: "bg-info/12 text-info",
};

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = "default",
  sparkline,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  sparkline?: ReactNode;
  className?: string;
}) {
  const renderedValue = typeof value === "number" ? <CountUp value={value} /> : value;

  return (
    <SpotlightCard className={cn("p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-muted-foreground text-xs font-medium">{label}</p>
        {icon && (
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover/spotlight:scale-105",
              TONE_ICON_BG[tone],
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className={cn("font-display tabular text-2xl font-semibold tracking-tight sm:text-[32px] sm:leading-none", TONE_ACCENT[tone])}>
          {renderedValue}
        </p>
        {sparkline}
      </div>
      {hint && <p className="text-muted-foreground mt-2 text-xs leading-relaxed">{hint}</p>}
    </SpotlightCard>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("glass rounded-2xl border-dashed px-6 py-12 text-center", className)}>
      {icon && (
        <div className="bg-primary/10 text-primary mx-auto mb-3.5 grid size-11 place-items-center rounded-xl">
          {icon}
        </div>
      )}
      <p className="font-display text-base font-semibold">{title}</p>
      {description && <p className="text-muted-foreground mx-auto mt-1.5 max-w-md text-sm leading-relaxed">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  );
}
