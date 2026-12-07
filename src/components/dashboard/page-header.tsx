import type { ReactNode } from "react";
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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b pb-4">
      <div className="min-w-0 space-y-1">
        {eyebrow && <div className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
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

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  className?: string;
}) {
  return (
    <div className={cn("bg-card rounded-xl border p-4 shadow-2xs transition-colors", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs font-medium">{label}</p>
        {icon && <span className="text-muted-foreground/80 shrink-0">{icon}</span>}
      </div>
      <p className={cn("tabular mt-2 text-2xl font-semibold tracking-tight", TONE_ACCENT[tone])}>{value}</p>
      {hint && <p className="text-muted-foreground mt-1 text-xs leading-relaxed">{hint}</p>}
    </div>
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
    <div className={cn("bg-card/50 rounded-xl border border-dashed px-6 py-10 text-center", className)}>
      {icon && (
        <div className="bg-muted text-muted-foreground mx-auto mb-3 grid size-10 place-items-center rounded-full">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold">{title}</p>
      {description && <p className="text-muted-foreground mx-auto mt-1.5 max-w-md text-sm leading-relaxed">{description}</p>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}
