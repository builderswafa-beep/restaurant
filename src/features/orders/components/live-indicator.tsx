import { cn } from "@/lib/utils";
import type { LiveStatus } from "../use-live-refresh";

export function LiveIndicator({ status, className }: { status: LiveStatus; className?: string }) {
  const label = status === "live" ? "Live" : status === "connecting" ? "Connecting…" : "Reconnecting… (refreshing every 30 s)";
  return (
    <p className={cn("text-muted-foreground flex items-center gap-2 text-xs", className)} role="status">
      <span
        className={cn(
          "size-2 rounded-full",
          status === "live" ? "animate-pulse-dot bg-success" : "bg-warning animate-pulse",
        )}
        aria-hidden
      />
      {label}
    </p>
  );
}
