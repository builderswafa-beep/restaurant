import { AlertCircle, Banknote, CheckCircle2, Clock, CreditCard, Smartphone, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

const METHOD = {
  upi: { label: "UPI", icon: Smartphone },
  card: { label: "Card", icon: CreditCard },
  cash: { label: "Cash", icon: Banknote },
} as const;

/**
 * The guest's stated payment plan on a QR order, and for "pay now" what the
 * guest did on the payment screen: left it unpaid ("Payment pending") or said
 * they paid ("Says paid", still to be checked). Information only: payments are
 * recorded in POS.
 */
export function GuestPaymentBadge({
  payment,
  className,
}: {
  payment: { timing: "now" | "later"; method: string; status?: "pending" | "claimed" | null } | null;
  className?: string;
}) {
  if (!payment) return null;
  const method = METHOD[payment.method as keyof typeof METHOD];
  const now = payment.timing === "now";
  const pending = now && payment.status === "pending";
  const claimed = now && payment.status === "claimed";
  const TimingIcon = pending ? AlertCircle : claimed ? CheckCircle2 : now ? Zap : Clock;
  const MethodIcon = method?.icon;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        pending
          ? "bg-destructive/10 text-destructive"
          : claimed
            ? "bg-success-muted text-success"
            : now
              ? "bg-warning-muted text-warning"
              : "bg-muted text-muted-foreground",
        className,
      )}
      title={
        pending
          ? "The guest closed the payment screen without paying. Collect it and record it in POS."
          : claimed
            ? "The guest says they've paid. Check it arrived, then record it in POS."
            : now
              ? "The guest wants to pay now. Collect and record it in POS."
              : "The guest will pay at the end."
      }
    >
      <TimingIcon className="size-3" aria-hidden />
      {pending ? "Payment pending" : claimed ? "Says paid · check" : now ? "Pay now" : "Pay later"}
      <span aria-hidden>·</span>
      {MethodIcon && <MethodIcon className="size-3" aria-hidden />}
      {method?.label ?? payment.method}
    </span>
  );
}
