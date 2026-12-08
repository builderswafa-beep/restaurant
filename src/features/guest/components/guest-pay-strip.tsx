"use client";

import { AlertCircle, Hourglass, ReceiptText } from "lucide-react";
import { formatMoney } from "@/lib/money";

/**
 * One row above the bottom navigation: this phone's order total (opens the
 * orders list) and, when a pay-now order isn't paid yet, "₹X pending · Pay".
 * When the guest said they've paid, it shows the amount being checked instead.
 */
export function GuestPayStrip({
  currency,
  totalMinor,
  orderCount,
  pendingMinor,
  checkingMinor,
  onOrders,
  onPay,
}: {
  currency: string;
  totalMinor: number;
  orderCount: number;
  pendingMinor: number;
  checkingMinor: number;
  onOrders: () => void;
  onPay: () => void;
}) {
  return (
    <div className="glass-strong shadow-elev-2 pointer-events-auto mx-auto mb-2 flex h-11 w-full max-w-2xl items-center gap-2 rounded-2xl bg-[color-mix(in_oklch,var(--card)_95%,transparent)] pr-1.5 pl-3 text-sm">
      <button
        type="button"
        onClick={onOrders}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        aria-label={`Your orders: ${orderCount}, total ${formatMoney(totalMinor, currency)}. Open orders`}
      >
        <ReceiptText className="text-muted-foreground size-4 shrink-0" />
        <span className="text-muted-foreground truncate">Total</span>
        <span className="font-semibold tabular-nums">{formatMoney(totalMinor, currency)}</span>
      </button>
      {pendingMinor > 0 ? (
        <button
          type="button"
          onClick={onPay}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-amber-500/15 px-3 text-xs font-semibold text-amber-800 dark:text-amber-300"
          aria-label={`Payment pending ${formatMoney(pendingMinor, currency)}. Pay now`}
        >
          <AlertCircle className="size-3.5" />
          <span className="tabular-nums">{formatMoney(pendingMinor, currency)} pending</span>
          <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: "var(--brand)", color: "var(--brand-foreground)" }}>
            Pay
          </span>
        </button>
      ) : checkingMinor > 0 ? (
        <span role="status" className="text-muted-foreground flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium">
          <Hourglass className="size-3.5" />
          <span className="tabular-nums">{formatMoney(checkingMinor, currency)} being checked</span>
        </span>
      ) : null}
    </div>
  );
}
