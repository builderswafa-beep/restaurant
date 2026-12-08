import { Banknote, Clock, CreditCard, Smartphone, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

const METHOD = {
  upi: { label: "UPI", icon: Smartphone },
  card: { label: "Card", icon: CreditCard },
  cash: { label: "Cash", icon: Banknote },
} as const;

/** The guest's stated payment plan on a QR order. Information only: nothing is paid yet. */
export function GuestPaymentBadge({
  payment,
  className,
}: {
  payment: { timing: "now" | "later"; method: string } | null;
  className?: string;
}) {
  if (!payment) return null;
  const method = METHOD[payment.method as keyof typeof METHOD];
  const now = payment.timing === "now";
  const TimingIcon = now ? Zap : Clock;
  const MethodIcon = method?.icon;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        now ? "bg-warning-muted text-warning" : "bg-muted text-muted-foreground",
        className,
      )}
      title={now ? "The guest wants to pay now. Collect and record it in POS." : "The guest will pay at the end."}
    >
      <TimingIcon className="size-3" aria-hidden />
      {now ? "Pay now" : "Pay later"}
      <span aria-hidden>·</span>
      {MethodIcon && <MethodIcon className="size-3" aria-hidden />}
      {method?.label ?? payment.method}
    </span>
  );
}
