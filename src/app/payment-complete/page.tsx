import type { Metadata } from "next";
import { CircleCheck } from "lucide-react";

export const metadata: Metadata = { title: "Payment sent", robots: { index: false } };

/** Where the payment provider returns a customer. The bill itself is updated by the provider's signed webhook. */
export default function PaymentCompletePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <CircleCheck className="text-success size-12" aria-hidden="true" />
      <h1 className="font-display text-2xl font-semibold">Thank you</h1>
      <p className="text-muted-foreground max-w-xs text-sm">
        The restaurant sees your payment as soon as it is confirmed. You can close this page.
      </p>
    </main>
  );
}
