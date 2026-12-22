"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { CircleCheck, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { minutesSince, useNow } from "@/features/orders/use-live-refresh";
import { formatMoney } from "@/lib/money";
import { PAYMENT_LINK_MINUTES } from "@/lib/payments/link";
import type { InvoiceRow, PaymentRow } from "../data";

type Provider = "razorpay" | "stripe";
const NAMES: Record<Provider, string> = { razorpay: "Razorpay", stripe: "Stripe" };

/** The bill's payment page that a customer could still pay, if there is one. */
export function useOpenOnlinePayment(invoice: InvoiceRow | null): PaymentRow | null {
  const now = useNow();
  return (
    invoice?.payments.find(
      (p) => p.method === "online" && p.status === "pending" && (minutesSince(p.created_at, now) ?? 0) < PAYMENT_LINK_MINUTES,
    ) ?? null
  );
}

/**
 * Takes a card or online payment: shows a QR code of the provider's payment page for
 * the customer to open on their phone. The provider's signed webhook marks the bill
 * paid, and this screen follows it live.
 */
export function OnlinePayment({
  slug,
  invoice,
  currency,
  providers,
  open,
  amountMinor,
}: {
  slug: string;
  invoice: InvoiceRow;
  currency: string;
  providers: Record<Provider, boolean>;
  /** The payment page already waiting for this bill. */
  open: PaymentRow | null;
  /** Amount to collect, or null when the typed amount isn't valid. */
  amountMinor: number | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Provider | "cancel" | null>(null);
  const [page, setPage] = useState<{ paymentId: string; url: string; amountMinor: number } | null>(null);
  const [svg, setSvg] = useState<{ url: string; markup: string } | null>(null);
  const url = page?.url;

  useEffect(() => {
    if (!url) return;
    let stopped = false;
    QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1c1917", light: "#ffffff" } })
      .then((markup) => !stopped && setSvg({ url, markup }))
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [url]);

  async function send(method: "POST" | "DELETE", body: Record<string, unknown>) {
    try {
      const res = await fetch("/api/pos/payments", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, invoiceId: invoice.id, ...body }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; paymentId?: string; url?: string; amountMinor?: number };
      if (!res.ok) toast.error(json.error ?? "Online payment isn't working right now. Please try again.");
      router.refresh();
      return res.ok ? json : null;
    } catch {
      toast.error("No connection. Please try again.");
      return null;
    }
  }

  async function show(provider: Provider, amount: number | null) {
    if (!amount) {
      toast.error("Enter an amount up to the balance due.");
      return;
    }
    setBusy(provider);
    const res = await send("POST", { provider, amountMinor: amount, idempotencyKey: crypto.randomUUID() });
    if (res?.url && res.paymentId) setPage({ paymentId: res.paymentId, url: res.url, amountMinor: res.amountMinor ?? amount });
    setBusy(null);
  }

  async function cancel() {
    setBusy("cancel");
    const res = await send("DELETE", {});
    if (res) {
      setPage(null);
      toast.success("Payment page cancelled.");
    }
    setBusy(null);
  }

  const status = page ? invoice.payments.find((p) => p.id === page.paymentId)?.status : undefined;
  const paid = status === "succeeded";
  const ended = status === "failed" || status === "cancelled";

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-muted-foreground text-xs font-medium">Pay online</p>
      {open && open.provider !== "manual" ? (
        <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-sm">
          <span>Waiting for {formatMoney(open.amount_minor, currency)}</span>
          <span className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void show(open.provider as Provider, open.amount_minor)}>
              Show QR code
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => void cancel()}>
              Cancel
            </Button>
          </span>
        </div>
      ) : (
        <div className="flex gap-2">
          {(["razorpay", "stripe"] as const)
            .filter((p) => providers[p])
            .map((p) => (
              <Button key={p} type="button" variant="outline" size="sm" className="flex-1" disabled={busy !== null} onClick={() => void show(p, amountMinor)}>
                {busy === p ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                {NAMES[p]}
              </Button>
            ))}
        </div>
      )}

      <Dialog open={page !== null} onOpenChange={(next) => !next && setPage(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{paid ? "Payment received" : `Collect ${formatMoney(page?.amountMinor ?? 0, currency)}`}</DialogTitle>
            <DialogDescription>
              {paid
                ? `${formatMoney(page?.amountMinor ?? 0, currency)} has been added to the bill.`
                : ended
                  ? "This payment page is closed. Start a new one to try again."
                  : "Ask the customer to scan this with their phone camera and pay."}
            </DialogDescription>
          </DialogHeader>
          {paid ? (
            <CircleCheck className="text-success mx-auto my-6 size-16" aria-hidden="true" />
          ) : ended ? null : (
            <div className="flex flex-col items-center gap-3">
              <div
                role="img"
                aria-label="QR code of the payment page"
                className="size-56 overflow-hidden rounded-2xl bg-white p-2 [&_svg]:size-full"
                // SVG generated locally by the qrcode library from the provider's link.
                dangerouslySetInnerHTML={svg && svg.url === url ? { __html: svg.markup } : undefined}
              />
              <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
                <Loader2 className="size-4 animate-spin" /> Waiting for the payment
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  void navigator.clipboard.writeText(url ?? "").then(
                    () => toast.success("Link copied."),
                    () => toast.error("Could not copy the link."),
                  )
                }
              >
                <Copy className="mr-2 size-4" /> Copy link
              </Button>
            </div>
          )}
          <DialogFooter>
            {!paid && !ended && (
              <Button variant="outline" disabled={busy !== null} onClick={() => void cancel()}>
                Cancel payment
              </Button>
            )}
            <Button onClick={() => setPage(null)}>{paid || ended ? "Done" : "Close"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
