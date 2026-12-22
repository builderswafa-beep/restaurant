"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney, minorToInput, parseMoneyToMinor } from "@/lib/money";
import { recordRefundAction } from "../actions";

function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}
import type { CashRegisterRow, InvoiceRow, PaymentRow } from "../data";

export function PaymentsLedger({
  slug,
  currency,
  timezone,
  invoices,
  registers,
  canRefund,
}: {
  slug: string;
  currency: string;
  timezone: string;
  invoices: InvoiceRow[];
  registers: CashRegisterRow[];
  canRefund: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [refundTarget, setRefundTarget] = useState<{ payment: PaymentRow; invoiceNumber: string | null } | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [pending, start] = useTransition();

  const totalCollected = invoices.reduce((sum, inv) => sum + inv.paid_minor, 0);
  const totalRefunded = invoices.reduce((sum, inv) => sum + inv.refunded_minor, 0);
  const totalPending = invoices
    .filter((i) => i.status === "issued" || i.status === "partially_paid")
    .reduce((sum, i) => sum + Math.max(0, i.total_minor - i.paid_minor), 0);

  const filteredInvoices = invoices.filter((inv) => {
    if (statusFilter !== "all" && inv.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (inv.invoice_number ?? "").toLowerCase().includes(q) ||
      (inv.bill_to_name ?? "").toLowerCase().includes(q)
    );
  });

  function submitRefund() {
    if (!refundTarget) return;
    const amt = parseMoneyToMinor(refundAmount, currency);
    if (amt == null || amt <= 0) {
      toast.error("Enter a valid refund amount.");
      return;
    }
    if (!refundReason.trim()) {
      toast.error("Provide a reason for the refund.");
      return;
    }
    start(async () => {
      const res = await recordRefundAction(
        slug,
        refundTarget.payment.id,
        amt,
        refundReason.trim(),
        crypto.randomUUID(),
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? "Refund recorded.");
      setRefundTarget(null);
      setRefundAmount("");
      setRefundReason("");
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Collected (Recent 100)</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {formatMoney(totalCollected, currency)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Pending Balance</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums text-primary">
            {formatMoney(totalPending, currency)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Refunded</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {formatMoney(totalRefunded, currency)}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Invoices &amp; Payments ({invoices.length})</TabsTrigger>
          <TabsTrigger value="registers">Cash Registers ({registers.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search invoice # or guest name…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {["all", "draft", "issued", "partially_paid", "paid", "void", "refunded"].map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={statusFilter === st ? "default" : "outline"}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? "All" : st.replace("_", " ")}
                </Button>
              ))}
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No invoices match your filters.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredInvoices.map((inv) => (
                <Card key={inv.id}>
                  <CardContent className="space-y-3 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          {inv.invoice_number ?? "Draft Bill"}
                          {inv.bill_to_name ? (
                            <span className="ml-2 text-sm font-normal text-muted-foreground">
                              · {inv.bill_to_name}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(inv.issued_at ?? inv.created_at, timezone)}
                          {inv.void_reason ? ` · Voided: ${inv.void_reason}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{formatMoney(inv.total_minor, currency)}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Paid {formatMoney(inv.paid_minor, currency)}
                            {inv.refunded_minor > 0 ? ` · Refunded ${formatMoney(inv.refunded_minor, currency)}` : ""}
                          </p>
                        </div>
                        <Badge variant={inv.status === "paid" ? "default" : inv.status === "void" || inv.status === "refunded" ? "destructive" : "outline"}>
                          {inv.status.replace("_", " ")}
                        </Badge>
                      </div>
                    </div>

                    {inv.payments.length > 0 ? (
                      <div className="divide-y rounded-lg border bg-muted/20">
                        {inv.payments.map((p) => {
                          const refundedSum = p.refunds
                            .filter((r) => r.status === "succeeded")
                            .reduce((a, r) => a + r.amount_minor, 0);
                          const refundable = p.amount_minor - refundedSum;
                          return (
                            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                              <div>
                                <span className="font-medium uppercase">{p.method}</span>
                                <span className="ml-2 text-muted-foreground">
                                  {p.provider === "manual" ? "Recorded by staff" : `via ${p.provider}`}
                                  {p.reference ? ` · Ref ${p.reference}` : ""}
                                </span>
                                {p.tip_minor > 0 ? (
                                  <span className="ml-2 text-muted-foreground">
                                    (+{formatMoney(p.tip_minor, currency)} tip)
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium tabular-nums">
                                  {formatMoney(p.amount_minor, currency)}
                                </span>
                                <Badge variant="secondary" className="text-xs">
                                  {p.status.replace("_", " ")}
                                </Badge>
                                {canRefund &&
                                (p.status === "succeeded" || p.status === "partially_refunded") &&
                                refundable > 0 ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-xs"
                                    onClick={() => {
                                      setRefundTarget({ payment: p, invoiceNumber: inv.invoice_number });
                                      setRefundAmount(minorToInput(refundable, currency));
                                    }}
                                  >
                                    <RotateCcw className="mr-1 size-3" />
                                    Refund
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="registers" className="mt-4 space-y-3">
          {registers.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No cash register sessions recorded yet.
              </CardContent>
            </Card>
          ) : (
            registers.map((r) => (
              <Card key={r.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
                  <div>
                    <p className="font-semibold">
                      {r.register_name}
                      <Badge className="ml-2" variant={r.status === "open" ? "default" : "secondary"}>
                        {r.status}
                      </Badge>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Opened {formatDateTime(r.opened_at, timezone)}
                      {r.closed_at ? ` · Closed ${formatDateTime(r.closed_at, timezone)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-6 text-xs tabular-nums">
                    <div>
                      <p className="text-muted-foreground">Opening Float</p>
                      <p className="font-medium">{formatMoney(r.opening_float_minor, currency)}</p>
                    </div>
                    {r.expected_cash_minor != null ? (
                      <div>
                        <p className="text-muted-foreground">Expected</p>
                        <p className="font-medium">{formatMoney(r.expected_cash_minor, currency)}</p>
                      </div>
                    ) : null}
                    {r.counted_cash_minor != null ? (
                      <div>
                        <p className="text-muted-foreground">Counted</p>
                        <p className="font-medium">{formatMoney(r.counted_cash_minor, currency)}</p>
                      </div>
                    ) : null}
                    {r.variance_minor != null ? (
                      <div>
                        <p className="text-muted-foreground">Variance</p>
                        <p className="font-semibold">{formatMoney(r.variance_minor, currency)}</p>
                      </div>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(refundTarget)} onOpenChange={(o) => !o && setRefundTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Refund</DialogTitle>
            <DialogDescription>
              Invoice {refundTarget?.invoiceNumber ?? "—"} · {refundTarget?.payment.method.toUpperCase()}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Refund Amount ({currency})</Label>
              <Input value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input
                placeholder="Customer dissatisfaction / overcharge"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </div>
            {refundTarget?.payment.method === "cash" && (
              <p className="text-muted-foreground text-xs">This comes out of the cash register that is open now.</p>
            )}
            {refundTarget && refundTarget.payment.provider !== "manual" && (
              <p className="text-muted-foreground text-xs">
                This only records the refund. Send the money back from your {refundTarget.payment.provider === "razorpay" ? "Razorpay" : "Stripe"} dashboard.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={pending} onClick={submitRefund}>
              Record Refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
