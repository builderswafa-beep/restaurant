"use client";

import { Banknote, CheckCircle2, CreditCard, Smartphone, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatMoney } from "@/lib/money";
import type { PayMethod } from "./payment-choice";
import { UpiPayActions, type GuestUpi } from "./guest-upi-pay";

export type PayNowOrder = {
  /** Orders this payment covers (one right after ordering; all unpaid ones from the reminder). */
  ids: string[];
  /** Order numbers for display and the UPI note, e.g. "12" or "12, 14". */
  number: string;
  totalMinor: number;
  method: PayMethod;
  /** Just placed: show "sent to the kitchen" above the amount. */
  fresh: boolean;
};

const METHOD: Record<PayMethod, { icon: LucideIcon; coming: string; ask: string }> = {
  upi: { icon: Smartphone, coming: "Your server is on the way to collect it by UPI.", ask: "Please ask your server to collect it by UPI." },
  card: { icon: CreditCard, coming: "Your server is bringing the card machine to your table.", ask: "Please ask your server for the card machine." },
  cash: { icon: Banknote, coming: "Your server is on the way to collect it. Please keep the amount ready.", ask: "Please pay your server in cash." },
};

/**
 * The pay-now screen. UPI (with the restaurant's UPI ID, INR): a button that
 * opens the guest's UPI app for the amount. Card or cash: the server is coming.
 * The guest answers "I've paid" (staff check and record it) or "Pay later";
 * closing it any other way counts as "Pay later", and staff are told it's pending.
 */
export function PayNowSheet({
  order,
  currency,
  upi,
  serverComing,
  onClose,
}: {
  order: PayNowOrder | null;
  currency: string;
  upi: GuestUpi | null;
  serverComing: boolean;
  onClose: (paid: boolean) => void;
}) {
  const method = order ? METHOD[order.method] : null;
  const canUpi = order?.method === "upi" && Boolean(upi) && currency === "INR" && order.totalMinor > 0;
  const plural = (order?.ids.length ?? 0) > 1;

  return (
    <Sheet open={order !== null} onOpenChange={(open) => !open && onClose(false)}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-2xl gap-0 overflow-y-auto overscroll-contain rounded-t-3xl p-0 pb-[max(1rem,env(safe-area-inset-bottom))] *:shrink-0"
      >
        {order && method && (
          <>
            <SheetHeader className="px-5 pt-5 pr-12">
              {order.fresh && (
                <p className="text-success flex items-center gap-1.5 text-sm font-medium">
                  <CheckCircle2 className="size-4" /> Order #{order.number} sent to the kitchen
                </p>
              )}
              <SheetTitle className="font-display text-xl">Pay now</SheetTitle>
              <SheetDescription>
                {order.fresh
                  ? "Amount for this order, including tax and any service charge."
                  : `Still to pay for order${plural ? "s" : ""} #${order.number}, including tax and any service charge.`}
              </SheetDescription>
            </SheetHeader>
            <div className="grid gap-4 px-4 pt-3 pb-2">
              <p className="font-display px-1 text-4xl font-bold tracking-tight tabular-nums">
                {formatMoney(order.totalMinor, currency)}
              </p>
              {canUpi ? (
                <UpiPayActions upi={upi!} amountMinor={order.totalMinor} note={`Order ${order.number}`} />
              ) : (
                <div className="bg-muted/50 flex items-start gap-3 rounded-2xl p-4 text-sm">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: "var(--brand)", color: "var(--brand-foreground)" }}
                  >
                    <method.icon className="size-5" />
                  </span>
                  <p className="pt-2.5 leading-snug font-medium">{serverComing ? method.coming : method.ask}</p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" className="h-12 rounded-2xl font-semibold" onClick={() => onClose(false)}>
                  Pay later
                </Button>
                <Button size="lg" className="h-12 rounded-2xl font-semibold" onClick={() => onClose(true)}>
                  <CheckCircle2 /> I&apos;ve paid
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
