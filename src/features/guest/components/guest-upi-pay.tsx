"use client";

import { useState } from "react";
import { Check, Copy, ReceiptText, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { upiPayLink } from "@/lib/upi";

export type GuestBill = { due_minor: number; currency: string; numbers: string[] };
export type GuestUpi = { vpa: string; payee: string };

/** Pay button (opens the UPI app with payee and amount), the UPI ID to copy, and what to do after paying. */
export function UpiPayActions({ upi, amountMinor, note }: { upi: GuestUpi; amountMinor: number; note?: string }) {
  const [copied, setCopied] = useState(false);
  const amount = formatMoney(amountMinor, "INR");
  const link = upiPayLink({ vpa: upi.vpa, payee: upi.payee, amountMinor, note });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(upi.vpa);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. The UPI ID is shown above.");
    }
  };
  return (
    <>
      <Button
        asChild
        size="lg"
        className="shadow-elev-2 h-13 rounded-2xl text-base font-semibold"
        style={{ background: "var(--brand)", color: "var(--brand-foreground)" }}
      >
        <a href={link}>
          <Smartphone className="size-5" /> Pay {amount} with UPI
        </a>
      </Button>
      <div className="bg-muted/50 flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-sm">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">Or pay to UPI ID</p>
          <p className="truncate font-mono font-medium">{upi.vpa}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="shrink-0 rounded-full" onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">
        Opens GPay, PhonePe, Paytm or any UPI app with the amount filled in. After paying, show the success screen to
        your server so they can mark it paid.
      </p>
    </>
  );
}

/**
 * The table's issued bill. With a UPI ID set (INR only), a button opens the
 * guest's UPI app with the payee and exact amount filled in. Payment is not
 * detected automatically: the guest shows the success screen to their server,
 * who records it in POS.
 */
export function GuestBillCard({ bill, upi }: { bill: GuestBill; upi: GuestUpi | null }) {
  const amount = formatMoney(bill.due_minor, bill.currency);
  const canUpi = Boolean(upi) && bill.currency === "INR" && bill.due_minor > 0;

  return (
    <section aria-labelledby="guest-bill-title" className="glass shadow-elev-2 mx-4 mb-3 grid gap-4 rounded-3xl border p-5">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-2xl"
          style={{ backgroundColor: "var(--brand)", color: "var(--brand-foreground)" }}
        >
          <ReceiptText className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="guest-bill-title" className="text-muted-foreground text-sm font-medium">
            Your bill is ready{bill.numbers.length > 0 && <span> · {bill.numbers.join(", ")}</span>}
          </h2>
          <p className="font-display text-3xl font-bold tracking-tight tabular-nums">{amount}</p>
          <p className="text-muted-foreground text-xs">Amount due, including tax and any service charge.</p>
        </div>
      </div>

      {canUpi ? (
        <UpiPayActions
          upi={upi!}
          amountMinor={bill.due_minor}
          note={bill.numbers.length ? `Bill ${bill.numbers.join(", ")}` : undefined}
        />
      ) : (
        <p className="text-muted-foreground text-sm">Your server will collect the payment.</p>
      )}
    </section>
  );
}
