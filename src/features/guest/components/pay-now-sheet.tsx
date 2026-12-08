"use client";

import { Banknote, CheckCircle2, CreditCard, Smartphone, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatMoney } from "@/lib/money";
import type { PayMethod } from "./payment-choice";
import { UpiPayActions, type GuestUpi } from "./guest-upi-pay";

export type PayNowOrder = { number: string; totalMinor: number; method: PayMethod };

const METHOD: Record<PayMethod, { icon: LucideIcon; coming: string; ask: string }> = {
  upi: { icon: Smartphone, coming: "Your server is on the way to collect it by UPI.", ask: "Please ask your server to collect it by UPI." },
  card: { icon: CreditCard, coming: "Your server is bringing the card machine to your table.", ask: "Please ask your server for the card machine." },
  cash: { icon: Banknote, coming: "Your server is on the way to collect it. Please keep the amount ready.", ask: "Please pay your server in cash." },
};

/**
 * Opens right after a "pay now" order. UPI (with the restaurant's UPI ID, INR):
 * a button that opens the guest's UPI app for this order's total. Card or cash:
 * the server is coming (the order raised a bill request). Staff record the payment.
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
  onClose: () => void;
}) {
  const method = order ? METHOD[order.method] : null;
  const canUpi = order?.method === "upi" && Boolean(upi) && currency === "INR" && order.totalMinor > 0;

  return (
    <Sheet open={order !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-2xl gap-0 overflow-y-auto overscroll-contain rounded-t-3xl p-0 pb-[max(1rem,env(safe-area-inset-bottom))] *:shrink-0"
      >
        {order && method && (
          <>
            <SheetHeader className="px-5 pt-5 pr-12">
              <p className="text-success flex items-center gap-1.5 text-sm font-medium">
                <CheckCircle2 className="size-4" /> Order #{order.number} sent to the kitchen
              </p>
              <SheetTitle className="font-display text-xl">Pay now</SheetTitle>
              <SheetDescription>Amount for this order, including tax and any service charge.</SheetDescription>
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
              <Button variant="outline" size="lg" className="h-12 rounded-2xl font-semibold" onClick={onClose}>
                Done
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
