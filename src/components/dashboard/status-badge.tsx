import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "info" | "warning" | "success" | "danger" | "brand";

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "border-border bg-secondary text-secondary-foreground",
  info: "border-info/25 bg-info-muted text-info",
  warning: "border-warning/30 bg-warning-muted text-warning",
  success: "border-success/25 bg-success-muted text-success",
  danger: "border-destructive/25 bg-destructive-muted text-destructive",
  brand: "border-primary/25 bg-primary/10 text-primary",
};

const DOT_CLASSES: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground",
  info: "bg-info",
  warning: "bg-warning",
  success: "bg-success",
  danger: "bg-destructive",
  brand: "bg-primary",
};

export function StatusBadge({
  tone = "neutral",
  dot = false,
  children,
  className,
}: {
  tone?: StatusTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT_CLASSES[tone])} />}
      {children}
    </span>
  );
}

export function orderStatusTone(status: string): StatusTone {
  switch (status) {
    case "placed":
    case "pending":
      return "brand";
    case "accepted":
    case "preparing":
    case "in_progress":
      return "warning";
    case "partially_ready":
      return "info";
    case "ready":
    case "served":
    case "completed":
      return "success";
    case "cancelled":
    case "rejected":
      return "danger";
    default:
      return "neutral";
  }
}

export function tableStatusTone(status: string): StatusTone {
  switch (status) {
    case "available":
      return "success";
    case "occupied":
    case "ordering":
      return "info";
    case "preparing":
      return "warning";
    case "food_ready":
      return "success";
    case "served":
      return "neutral";
    case "bill_requested":
    case "payment_pending":
      return "brand";
    case "disabled":
      return "danger";
    default:
      return "neutral";
  }
}

export function invoiceStatusTone(status: string): StatusTone {
  switch (status) {
    case "paid":
      return "success";
    case "issued":
    case "partially_paid":
      return "warning";
    case "draft":
      return "info";
    case "void":
    case "refunded":
      return "danger";
    default:
      return "neutral";
  }
}

export function reservationStatusTone(status: string): StatusTone {
  switch (status) {
    case "confirmed":
    case "seated":
      return "success";
    case "pending":
      return "warning";
    case "completed":
      return "neutral";
    case "cancelled":
    case "no_show":
      return "danger";
    default:
      return "neutral";
  }
}
