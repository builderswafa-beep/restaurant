"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Banknote,
  Check,
  CreditCard,
  Loader2,
  Minus,
  Percent,
  Plus,
  Printer,
  Receipt,
  Scissors,
  ShieldCheck,
  Smartphone,
  Split,
  Trash2,
  X,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import { GuestMenuView } from "@/features/guest/components/guest-menu-view";
import type { GuestMenu } from "@/features/guest/menu-data";
import { addLine, cartCount, cartEstimate, setQuantity, type CartLine } from "@/features/guest/cart";
import { closeSessionAction } from "@/features/orders/actions";
import { LiveIndicator } from "@/features/orders/components/live-indicator";
import { useLiveRefresh } from "@/features/orders/use-live-refresh";
import {
  applyDiscountAction,
  approveDiscountAction,
  closeCashRegisterAction,
  createSessionInvoiceAction,
  createTakeawayPosBillAction,
  issueInvoiceAction,
  openCashRegisterAction,
  recordManualPaymentAction,
  removeDiscountAction,
  splitInvoiceAction,
  voidInvoiceAction,
} from "../actions";
import type { ActiveSessionBilling, InvoiceRow, PosWorkspaceData } from "../data";
import { InvoiceCustomerPanel } from "./invoice-customer-panel";

const INVOICE_STATUS_BADGE: Record<InvoiceRow["status"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  draft: { label: "Draft", variant: "secondary" },
  issued: { label: "Issued", variant: "outline" },
  partially_paid: { label: "Partial", variant: "outline" },
  paid: { label: "Paid", variant: "default" },
  void: { label: "Void", variant: "destructive" },
  refunded: { label: "Refunded", variant: "destructive" },
};

export function PosWorkspace({
  slug,
  restaurantName,
  branchId,
  currency,
  data,
  menu,
  onlineProviders,
  initialSessionId,
  can,
}: {
  slug: string;
  restaurantName: string;
  branchId: string;
  currency: string;
  data: PosWorkspaceData;
  menu: GuestMenu;
  onlineProviders: { razorpay: boolean; stripe: boolean };
  initialSessionId?: string;
  can: {
    manageBilling: boolean;
    discount: boolean;
    approveDiscount: boolean;
    manageCash: boolean;
    manageOrders: boolean;
    closeTables: boolean;
    viewCustomers: boolean;
  };
}) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    initialSessionId ?? data.sessions[0]?.sessionId ?? null,
  );
  const [selectedStandaloneId, setSelectedStandaloneId] = useState<string | null>(
    !initialSessionId && data.sessions.length === 0 ? (data.standaloneInvoices[0]?.id ?? null) : null,
  );
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Cash register dialogs
  const [openRegDialog, setOpenRegDialog] = useState(false);
  const [openFloatInput, setOpenFloatInput] = useState("0");
  const [closeRegDialog, setCloseRegDialog] = useState(false);
  const [countedCashInput, setCountedCashInput] = useState("0");
  const [closeRegNotes, setCloseRegNotes] = useState("");

  // Discount dialog
  const [discountDialog, setDiscountDialog] = useState(false);
  const [discountMode, setDiscountMode] = useState<"percentage" | "fixed" | "coupon">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [couponCode, setCouponCode] = useState("");

  // Split & Void dialogs
  const [splitDialog, setSplitDialog] = useState(false);
  const [splitWays, setSplitWays] = useState("2");
  const [voidDialog, setVoidDialog] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Payment inputs
  const [payMethod, setPayMethod] = useState<"cash" | "card" | "upi" | "other">("cash");
  const [payAmountInput, setPayAmountInput] = useState("");
  const [payTipInput, setPayTipInput] = useState("");
  const [payRef, setPayRef] = useState("");

  // Takeaway POS cart
  const [takeawayCart, setTakeawayCart] = useState<CartLine[]>([]);
  const [takeawayNotes, setTakeawayNotes] = useState("");

  const liveStatus = useLiveRefresh(branchId, ["invoices", "payments", "orders", "table_sessions"]);

  function run<T>(fn: () => Promise<ActionResult<T>>, onSuccess?: (data: T) => void) {
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.message) toast.success(res.message);
      onSuccess?.(res.data);
    });
  }

  const activeSession: ActiveSessionBilling | null =
    data.sessions.find((s) => s.sessionId === selectedSessionId) ?? null;

  const currentInvoices: InvoiceRow[] = activeSession
    ? activeSession.invoices
    : selectedStandaloneId
      ? data.standaloneInvoices.filter((i) => i.id === selectedStandaloneId)
      : [];

  const activeInvoice: InvoiceRow | null =
    currentInvoices.find((i) => i.id === selectedInvoiceId) ?? currentInvoices[0] ?? null;

  const balanceMinor = activeInvoice ? Math.max(0, activeInvoice.total_minor - activeInvoice.paid_minor) : 0;

  async function initiateOnlinePayment(provider: "razorpay" | "stripe") {
    if (!activeInvoice || balanceMinor <= 0) return;
    const amountMinor = payAmountInput.trim()
      ? (parseMoneyToMinor(payAmountInput, currency) ?? balanceMinor)
      : balanceMinor;
    const res = await fetch("/api/pos/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug,
        invoiceId: activeInvoice.id,
        provider,
        amountMinor,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    const json = (await res.json()) as { error?: string; order?: { id: string }; intent?: { id: string } };
    if (!res.ok) {
      toast.error(json.error ?? "Could not start online payment.");
      return;
    }
    toast.success(
      provider === "razorpay"
        ? `Razorpay order ${json.order?.id} created. Waiting for webhook confirmation.`
        : `Stripe PaymentIntent ${json.intent?.id} created. Waiting for webhook confirmation.`,
    );
  }

  return (
    <div className="space-y-4">
      {/* Cash Register Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="flex items-center gap-3">
          <Banknote className="size-5 text-primary" />
          <div>
            <p className="text-sm font-medium">
              {data.openRegister
                ? `Register "${data.openRegister.register_name}" is open`
                : "Cash register is closed"}
            </p>
            <p className="text-xs text-muted-foreground">
              {data.openRegister
                ? `Opening float: ${formatMoney(data.openRegister.opening_float_minor, currency)}`
                : "Open a register session before taking cash payments."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LiveIndicator status={liveStatus} />
          {can.manageCash &&
            (data.openRegister ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCountedCashInput(minorToInput(data.openRegister!.opening_float_minor, currency));
                  setCloseRegDialog(true);
                }}
              >
                Close Register
              </Button>
            ) : (
              <Button size="sm" onClick={() => setOpenRegDialog(true)}>
                Open Register
              </Button>
            ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        {/* Left column: Active Tables + Takeaway POS */}
        <Tabs defaultValue="tables" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="tables">
              Tables ({data.sessions.length})
            </TabsTrigger>
            <TabsTrigger value="takeaway">Takeaway POS</TabsTrigger>
          </TabsList>

          <TabsContent value="tables" className="mt-3 space-y-3">
            {data.sessions.length === 0 && data.standaloneInvoices.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  No active tables or open takeaway bills right now.
                </CardContent>
              </Card>
            ) : null}

            {data.sessions.map((s) => {
              const isSelected = s.sessionId === selectedSessionId;
              const openInv = s.invoices.find((i) => i.status !== "paid");
              const allPaid = s.invoices.length > 0 && s.invoices.every((i) => i.status === "paid") && s.unbilledItemsCount === 0;
              return (
                <button
                  key={s.sessionId}
                  type="button"
                  onClick={() => {
                    setSelectedSessionId(s.sessionId);
                    setSelectedStandaloneId(null);
                    setSelectedInvoiceId(null);
                    setPayAmountInput("");
                  }}
                  className={cn(
                    "w-full rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-primary/50",
                    isSelected && "border-primary ring-1 ring-primary",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {s.tableCode}
                      {s.areaName ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">({s.areaName})</span> : null}
                    </span>
                    <Badge variant={allPaid ? "default" : openInv ? "outline" : "secondary"}>
                      {allPaid
                        ? "Settled"
                        : openInv
                          ? INVOICE_STATUS_BADGE[openInv.status].label
                          : s.tableStatus.replace("_", " ")}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {s.ordersCount} order{s.ordersCount === 1 ? "" : "s"} · {s.partySize} guest{s.partySize === 1 ? "" : "s"}
                    </span>
                    {s.unbilledItemsCount > 0 ? (
                      <span className="font-medium text-foreground">
                        Unbilled: {formatMoney(s.unbilledTotalMinor, currency)}
                      </span>
                    ) : openInv ? (
                      <span className="font-medium text-foreground">
                        Due: {formatMoney(openInv.total_minor - openInv.paid_minor, currency)}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}

            {data.standaloneInvoices.length > 0 ? (
              <div className="pt-2">
                <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Open Takeaway Bills
                </p>
                <div className="space-y-2">
                  {data.standaloneInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        setSelectedSessionId(null);
                        setSelectedStandaloneId(inv.id);
                        setSelectedInvoiceId(inv.id);
                        setPayAmountInput("");
                      }}
                      className={cn(
                        "w-full rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/50",
                        selectedStandaloneId === inv.id && "border-primary ring-1 ring-primary",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">{inv.invoice_number ?? "Draft Takeaway"}</span>
                        <Badge variant={INVOICE_STATUS_BADGE[inv.status].variant}>
                          {INVOICE_STATUS_BADGE[inv.status].label}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Due: {formatMoney(inv.total_minor - inv.paid_minor, currency)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="takeaway" className="mt-3 space-y-3">
            {!can.manageOrders ? (
              <Card>
                <CardContent className="py-6 text-sm text-muted-foreground">
                  You need <code>orders.manage</code> permission to place takeaway POS orders.
                </CardContent>
              </Card>
            ) : (
              <>
                <div className="max-h-[420px] overflow-y-auto rounded-xl border bg-card p-2">
                  <GuestMenuView
                    menu={menu}
                    currency={currency}
                    pricesIncludeTax={data.settings.pricesIncludeTax}
                    onAdd={(line) => setTakeawayCart((prev) => addLine(prev, line))}
                  />
                </div>
                {takeawayCart.length > 0 ? (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">Takeaway Cart ({cartCount(takeawayCart)})</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {takeawayCart.map((line) => (
                        <div key={line.key} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium">{line.name}</span>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-6"
                              onClick={() => setTakeawayCart((c) => setQuantity(c, line.key, line.quantity - 1))}
                            >
                              <Minus className="size-3" />
                            </Button>
                            <span className="w-5 text-center">{line.quantity}</span>
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-6"
                              onClick={() => setTakeawayCart((c) => setQuantity(c, line.key, line.quantity + 1))}
                            >
                              <Plus className="size-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                      <Input
                        placeholder="Customer / order note (optional)"
                        value={takeawayNotes}
                        onChange={(e) => setTakeawayNotes(e.target.value)}
                      />
                      <div className="flex items-center justify-between pt-1 text-sm font-semibold">
                        <span>Estimated</span>
                        <span>{formatMoney(cartEstimate(takeawayCart), currency)}</span>
                      </div>
                      <Button
                        className="w-full"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () =>
                              createTakeawayPosBillAction(
                                slug,
                                branchId,
                                takeawayCart.map((l) => ({
                                  menu_item_id: l.itemId,
                                  variant_id: l.variantId,
                                  addon_ids: l.addonIds,
                                  quantity: l.quantity,
                                  special_instructions: l.instructions || undefined,
                                })),
                                crypto.randomUUID(),
                                takeawayNotes,
                              ),
                            ({ invoiceId }) => {
                              setTakeawayCart([]);
                              setTakeawayNotes("");
                              setSelectedSessionId(null);
                              setSelectedStandaloneId(invoiceId);
                              setSelectedInvoiceId(invoiceId);
                            },
                          )
                        }
                      >
                        {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Receipt className="mr-2 size-4" />}
                        Place Order &amp; Create Bill
                      </Button>
                    </CardContent>
                  </Card>
                ) : null}
              </>
            )}
          </TabsContent>
        </Tabs>

        {/* Right column: Billing Workspace */}
        <div className="space-y-4">
          {!activeSession && !activeInvoice ? (
            <Card>
              <CardContent className="flex min-h-[320px] flex-col items-center justify-center text-center">
                <Receipt className="mb-3 size-10 text-muted-foreground/50" />
                <p className="font-medium">Select a table or create a takeaway order</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Prepare bills, apply discounts, split checks, and collect payments here.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              {activeSession ? (
                <Card>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div>
                      <h2 className="text-lg font-semibold">
                        Table {activeSession.tableCode}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {activeSession.inProgressCount > 0
                          ? `${activeSession.inProgressCount} order(s) still in kitchen/ready`
                          : "All orders served"}
                        {activeSession.unbilledItemsCount > 0
                          ? ` · ${activeSession.unbilledItemsCount} unbilled item(s) (${formatMoney(activeSession.unbilledTotalMinor, currency)})`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {can.manageBilling && activeSession.unbilledItemsCount > 0 ? (
                        <Button
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            run(
                              () => createSessionInvoiceAction(slug, activeSession.sessionId),
                              ({ id }) => setSelectedInvoiceId(id),
                            )
                          }
                        >
                          <Receipt className="mr-1.5 size-4" />
                          {activeSession.invoices.some((i) => i.status === "draft")
                            ? "Add Unbilled Items to Draft"
                            : "Generate Bill"}
                        </Button>
                      ) : null}
                      {can.closeTables ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending || activeSession.inProgressCount > 0}
                          onClick={() =>
                            run(() => closeSessionAction(slug, activeSession.sessionId), () => {
                              setSelectedSessionId(null);
                              setSelectedInvoiceId(null);
                            })
                          }
                        >
                          <Check className="mr-1.5 size-4" />
                          Close Table
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {/* Split tabs if multiple invoices exist on this session */}
              {currentInvoices.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  {currentInvoices.map((inv, idx) => (
                    <Button
                      key={inv.id}
                      variant={activeInvoice?.id === inv.id ? "default" : "outline"}
                      className="min-h-11 rounded-xl"
                      onClick={() => {
                        setSelectedInvoiceId(inv.id);
                        setPayAmountInput("");
                      }}
                    >
                      {inv.invoice_number ?? `Share ${idx + 1}/${currentInvoices.length}`} ·{" "}
                      {formatMoney(inv.total_minor - inv.paid_minor, currency)} due
                    </Button>
                  ))}
                </div>
              ) : null}

              {activeInvoice ? (
                <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
                  {/* Invoice details */}
                  <Card className="glass">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                      <div>
                        <CardTitle className="text-base">
                          {activeInvoice.invoice_number ?? "Draft Bill"}
                        </CardTitle>
                        <p className="text-xs text-muted-foreground">
                          {activeInvoice.bill_to_name ? `Bill to: ${activeInvoice.bill_to_name}` : "Walk-in / Table guest"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={INVOICE_STATUS_BADGE[activeInvoice.status].variant}>
                          {INVOICE_STATUS_BADGE[activeInvoice.status].label}
                        </Badge>
                        <Button variant="outline" size="sm" onClick={() => setReceiptOpen(true)}>
                          <Printer className="mr-1.5 size-3.5" />
                          Receipt
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="divide-y rounded-lg border">
                        {activeInvoice.items.map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                            <div>
                              <p className="font-medium">
                                {item.quantity} × {item.description}
                                {item.is_complimentary ? (
                                  <Badge variant="secondary" className="ml-2 text-[10px]">
                                    Comp
                                  </Badge>
                                ) : null}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatMoney(item.unit_price_minor, currency)} each
                                {item.tax_rate_bps > 0 ? ` · Tax ${(item.tax_rate_bps / 100).toFixed(2)}%` : ""}
                              </p>
                            </div>
                            <span className="font-medium tabular-nums">
                              {formatMoney(item.total_minor, currency)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <InvoiceCustomerPanel
                        key={activeInvoice.id}
                        slug={slug}
                        currency={currency}
                        invoice={activeInvoice}
                        loyalty={data.loyalty}
                        can={{ manageBilling: can.manageBilling, discount: can.discount, viewCustomers: can.viewCustomers }}
                      />

                      {/* Discounts */}
                      {activeInvoice.discounts.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-muted-foreground">Discounts</p>
                          {activeInvoice.discounts.map((d) => (
                            <div
                              key={d.id}
                              className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-1.5 text-xs"
                            >
                              <div>
                                <span className="font-medium">{d.reason ?? "Discount"}</span>
                                {d.requires_approval && !d.approved_at ? (
                                  <Badge variant="destructive" className="ml-2 text-[10px]">
                                    Needs approval
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                  -{formatMoney(d.amount_minor, currency)}
                                </span>
                                {d.requires_approval && !d.approved_at && can.approveDiscount ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-xs"
                                    disabled={pending}
                                    onClick={() => run(() => approveDiscountAction(slug, d.id))}
                                  >
                                    <ShieldCheck className="mr-1 size-3" />
                                    Approve
                                  </Button>
                                ) : null}
                                {activeInvoice.status === "draft" && (can.discount || can.manageBilling) ? (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="size-6"
                                    disabled={pending}
                                    aria-label={`Remove ${d.reason ?? "discount"}`}
                                    onClick={() => run(() => removeDiscountAction(slug, d.id))}
                                  >
                                    <Trash2 className="size-3" />
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Totals */}
                      <div className="space-y-1.5 border-t pt-3 text-sm">
                        <div className="flex justify-between text-muted-foreground">
                          <span>Subtotal</span>
                          <span className="tabular-nums">{formatMoney(activeInvoice.subtotal_minor, currency)}</span>
                        </div>
                        {activeInvoice.discount_minor > 0 ? (
                          <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                            <span>Discount</span>
                            <span className="tabular-nums">-{formatMoney(activeInvoice.discount_minor, currency)}</span>
                          </div>
                        ) : null}
                        {activeInvoice.service_charge_minor > 0 ? (
                          <div className="flex justify-between text-muted-foreground">
                            <span>{data.settings.serviceChargeLabel}</span>
                            <span className="tabular-nums">{formatMoney(activeInvoice.service_charge_minor, currency)}</span>
                          </div>
                        ) : null}
                        {activeInvoice.tax_breakdown.length > 0 ? (
                          activeInvoice.tax_breakdown.map((tb, idx) => (
                            <div key={idx} className="flex justify-between text-xs text-muted-foreground">
                              <span>
                                {tb.name} ({(tb.rate_bps / 100).toFixed(2)}%)
                                {activeInvoice.prices_include_tax ? " (incl.)" : ""}
                              </span>
                              <span className="tabular-nums">{formatMoney(tb.amount_minor, currency)}</span>
                            </div>
                          ))
                        ) : activeInvoice.tax_minor > 0 ? (
                          <div className="flex justify-between text-muted-foreground">
                            <span>Tax{activeInvoice.prices_include_tax ? " (incl.)" : ""}</span>
                            <span className="tabular-nums">{formatMoney(activeInvoice.tax_minor, currency)}</span>
                          </div>
                        ) : null}
                        <div className="flex justify-between border-t pt-2 text-base font-semibold">
                          <span>Total</span>
                          <span className="tabular-nums">{formatMoney(activeInvoice.total_minor, currency)}</span>
                        </div>
                        {activeInvoice.paid_minor > 0 ? (
                          <div className="flex justify-between text-sm text-muted-foreground">
                            <span>Paid</span>
                            <span className="tabular-nums">{formatMoney(activeInvoice.paid_minor, currency)}</span>
                          </div>
                        ) : null}
                        {balanceMinor > 0 ? (
                          <div className="flex justify-between text-sm font-semibold text-primary">
                            <span>Balance Due</span>
                            <span className="tabular-nums">{formatMoney(balanceMinor, currency)}</span>
                          </div>
                        ) : null}
                      </div>

                      {/* Draft / Issue / Split / Void controls */}
                      {can.manageBilling ? (
                        <div className="flex flex-wrap gap-2 border-t pt-3">
                          {activeInvoice.status === "draft" ? (
                            <>
                              <Button
                                size="sm"
                                disabled={pending}
                                onClick={() => run(() => issueInvoiceAction(slug, activeInvoice.id))}
                              >
                                <Check className="mr-1.5 size-4" />
                                Issue Invoice
                              </Button>
                              {can.discount ? (
                                <Button variant="outline" size="sm" onClick={() => setDiscountDialog(true)}>
                                  <Percent className="mr-1.5 size-3.5" />
                                  Discount / Coupon
                                </Button>
                              ) : null}
                              <Button variant="outline" size="sm" onClick={() => setSplitDialog(true)}>
                                <Split className="mr-1.5 size-3.5" />
                                Split Evenly
                              </Button>
                            </>
                          ) : null}
                          {(activeInvoice.status === "draft" || activeInvoice.status === "issued") &&
                          activeInvoice.paid_minor === 0 ? (
                            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setVoidDialog(true)}>
                              <X className="mr-1.5 size-3.5" />
                              Void
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>

                  {/* Payment Collection */}
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base">Collect Payment</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {activeInvoice.status === "draft" ? (
                        <p className="text-sm text-muted-foreground">
                          Issue the invoice first to assign a fiscal-year invoice number and collect payment.
                        </p>
                      ) : balanceMinor === 0 ? (
                        <div className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                          This invoice is fully paid.
                        </div>
                      ) : !can.manageBilling ? (
                        <p className="text-sm text-muted-foreground">
                          You need <code>billing.manage</code> to record payments.
                        </p>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            {(
                              [
                                { id: "cash", label: "Cash", icon: Banknote },
                                { id: "card", label: "Card", icon: CreditCard },
                                { id: "upi", label: "UPI", icon: Smartphone },
                                { id: "other", label: "Other", icon: Scissors },
                              ] as const
                            ).map((m) => (
                              <Button
                                key={m.id}
                                type="button"
                                variant={payMethod === m.id ? "default" : "outline"}
                                size="sm"
                                onClick={() => setPayMethod(m.id)}
                              >
                                <m.icon className="mr-1.5 size-3.5" />
                                {m.label}
                              </Button>
                            ))}
                          </div>

                          <div className="space-y-2">
                            <Label>Amount ({currency})</Label>
                            <Input
                              placeholder={minorToInput(balanceMinor, currency)}
                              value={payAmountInput}
                              onChange={(e) => setPayAmountInput(e.target.value)}
                            />
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setPayAmountInput(minorToInput(balanceMinor, currency))}
                              >
                                Full ({formatMoney(balanceMinor, currency)})
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setPayAmountInput(minorToInput(Math.ceil(balanceMinor / 2), currency))}
                              >
                                50%
                              </Button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-xs">Tip (optional)</Label>
                              <Input
                                placeholder="0.00"
                                value={payTipInput}
                                onChange={(e) => setPayTipInput(e.target.value)}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Ref / Slip #</Label>
                              <Input
                                placeholder="UPI / Auth code"
                                value={payRef}
                                onChange={(e) => setPayRef(e.target.value)}
                              />
                            </div>
                          </div>

                          <Button
                            className="w-full"
                            disabled={pending}
                            onClick={() => {
                              const amt = payAmountInput.trim()
                                ? parseMoneyToMinor(payAmountInput, currency)
                                : balanceMinor;
                              const tip = payTipInput.trim() ? parseMoneyToMinor(payTipInput, currency) : 0;
                              if (amt == null || amt <= 0) {
                                toast.error("Enter a valid payment amount.");
                                return;
                              }
                              if (tip == null || tip < 0) {
                                toast.error("Enter a valid tip amount.");
                                return;
                              }
                              run(
                                () =>
                                  recordManualPaymentAction(slug, {
                                    invoiceId: activeInvoice.id,
                                    method: payMethod,
                                    amountMinor: amt,
                                    tipMinor: tip,
                                    reference: payRef,
                                    cashSessionId: data.openRegister?.id ?? null,
                                    idempotencyKey: crypto.randomUUID(),
                                  }),
                                () => {
                                  setPayAmountInput("");
                                  setPayTipInput("");
                                  setPayRef("");
                                },
                              );
                            }}
                          >
                            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                            Record {payMethod.toUpperCase()} Payment
                          </Button>

                          {(onlineProviders.razorpay || onlineProviders.stripe) && (
                            <div className="space-y-2 border-t pt-3">
                              <p className="text-xs font-medium text-muted-foreground">Online Payment Link</p>
                              <div className="flex gap-2">
                                {onlineProviders.razorpay ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="flex-1"
                                    onClick={() => void initiateOnlinePayment("razorpay")}
                                  >
                                    Razorpay
                                  </Button>
                                ) : null}
                                {onlineProviders.stripe ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="flex-1"
                                    onClick={() => void initiateOnlinePayment("stripe")}
                                  >
                                    Stripe
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {activeInvoice.payments.length > 0 ? (
                        <div className="space-y-1.5 border-t pt-3">
                          <p className="text-xs font-medium text-muted-foreground">Recorded Payments</p>
                          {activeInvoice.payments.map((p) => (
                            <div key={p.id} className="flex items-center justify-between text-xs">
                              <span className="uppercase">
                                {p.method} {p.reference ? `(${p.reference})` : ""}
                              </span>
                              <span className="font-medium tabular-nums">
                                {formatMoney(p.amount_minor, currency)} · {p.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Open Register Dialog */}
      <Dialog open={openRegDialog} onOpenChange={setOpenRegDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open Cash Register</DialogTitle>
            <DialogDescription>Enter the starting cash float in the drawer.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Opening Float ({currency})</Label>
            <Input value={openFloatInput} onChange={(e) => setOpenFloatInput(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenRegDialog(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                const amt = parseMoneyToMinor(openFloatInput || "0", currency);
                if (amt == null || amt < 0) {
                  toast.error("Enter a valid amount.");
                  return;
                }
                run(() => openCashRegisterAction(slug, branchId, amt), () => setOpenRegDialog(false));
              }}
            >
              Open Register
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close Register Dialog */}
      <Dialog open={closeRegDialog} onOpenChange={setCloseRegDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close Cash Register</DialogTitle>
            <DialogDescription>Count the physical cash in the drawer to reconcile variance.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Counted Cash ({currency})</Label>
              <Input value={countedCashInput} onChange={(e) => setCountedCashInput(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <Input value={closeRegNotes} onChange={(e) => setCloseRegNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseRegDialog(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !data.openRegister}
              onClick={() => {
                const amt = parseMoneyToMinor(countedCashInput || "0", currency);
                if (amt == null || amt < 0) {
                  toast.error("Enter a valid counted cash amount.");
                  return;
                }
                run(
                  () => closeCashRegisterAction(slug, data.openRegister!.id, amt, closeRegNotes),
                  (res) => {
                    toast.info(
                      `Expected ${formatMoney(res.expected_cash_minor, currency)} · Variance ${formatMoney(res.variance_minor, currency)}`,
                    );
                    setCloseRegDialog(false);
                  },
                );
              }}
            >
              Close &amp; Reconcile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discount Dialog */}
      <Dialog open={discountDialog} onOpenChange={setDiscountDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply Discount or Coupon</DialogTitle>
            <DialogDescription>Discounts over 20% require manager approval before issuing.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant={discountMode === "percentage" ? "default" : "outline"}
                size="sm"
                onClick={() => setDiscountMode("percentage")}
              >
                Percentage %
              </Button>
              <Button
                type="button"
                variant={discountMode === "fixed" ? "default" : "outline"}
                size="sm"
                onClick={() => setDiscountMode("fixed")}
              >
                Fixed ({currency})
              </Button>
              <Button
                type="button"
                variant={discountMode === "coupon" ? "default" : "outline"}
                size="sm"
                onClick={() => setDiscountMode("coupon")}
              >
                Coupon
              </Button>
            </div>
            {discountMode === "coupon" ? (
              <div className="space-y-1.5">
                <Label>Coupon Code</Label>
                <Input
                  placeholder="WELCOME10"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label>{discountMode === "percentage" ? "Percentage (e.g. 10)" : `Amount (${currency})`}</Label>
                  <Input value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Reason</Label>
                  <Input
                    placeholder="Loyalty / Manager comp"
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDiscountDialog(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !activeInvoice}
              onClick={() => {
                if (!activeInvoice) return;
                if (discountMode === "coupon") {
                  if (!couponCode.trim()) {
                    toast.error("Enter a coupon code.");
                    return;
                  }
                  run(
                    () =>
                      applyDiscountAction(slug, activeInvoice.id, {
                        discountType: "fixed",
                        value: 1,
                        couponCode: couponCode.trim(),
                      }),
                    () => {
                      setCouponCode("");
                      setDiscountDialog(false);
                    },
                  );
                  return;
                }
                const val =
                  discountMode === "percentage"
                    ? Math.round(Number(discountValue) * 100)
                    : parseMoneyToMinor(discountValue, currency);
                if (val == null || !Number.isFinite(val) || val <= 0) {
                  toast.error("Enter a valid discount value.");
                  return;
                }
                run(
                  () =>
                    applyDiscountAction(slug, activeInvoice.id, {
                      discountType: discountMode,
                      value: val,
                      reason: discountReason,
                    }),
                  () => {
                    setDiscountValue("");
                    setDiscountReason("");
                    setDiscountDialog(false);
                  },
                );
              }}
            >
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Split Dialog */}
      <Dialog open={splitDialog} onOpenChange={setSplitDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Split Bill Evenly</DialogTitle>
            <DialogDescription>Divide this draft bill into equal shares (2–12).</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Number of ways</Label>
            <Input type="number" min={2} max={12} value={splitWays} onChange={(e) => setSplitWays(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSplitDialog(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !activeInvoice}
              onClick={() => {
                const ways = Number(splitWays);
                if (!activeInvoice || !Number.isInteger(ways) || ways < 2 || ways > 12) {
                  toast.error("Enter a number between 2 and 12.");
                  return;
                }
                run(() => splitInvoiceAction(slug, activeInvoice.id, ways), () => {
                  setSelectedInvoiceId(null);
                  setSplitDialog(false);
                });
              }}
            >
              Split Bill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void Dialog */}
      <Dialog open={voidDialog} onOpenChange={setVoidDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void Invoice</DialogTitle>
            <DialogDescription>Provide a reason for voiding this invoice.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Wrong table / duplicate" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || !activeInvoice}
              onClick={() => {
                if (!activeInvoice || !voidReason.trim()) {
                  toast.error("Enter a reason.");
                  return;
                }
                run(() => voidInvoiceAction(slug, activeInvoice.id, voidReason), () => {
                  setVoidReason("");
                  setSelectedInvoiceId(null);
                  setVoidDialog(false);
                });
              }}
            >
              Void Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Printable Receipt Dialog */}
      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent className="max-w-sm print:border-0 print:shadow-none">
          {activeInvoice ? (
            <div className="space-y-3 font-mono text-xs">
              <div className="text-center">
                <p className="text-sm font-bold">{restaurantName}</p>
                {data.settings.taxRegistrationNumber ? (
                  <p>Tax ID: {data.settings.taxRegistrationNumber}</p>
                ) : null}
                {data.settings.receiptHeader ? <p className="mt-1">{data.settings.receiptHeader}</p> : null}
                <p className="mt-1 font-semibold">{activeInvoice.invoice_number ?? "PROFORMA DRAFT"}</p>
              </div>
              <div className="border-y border-dashed py-2 space-y-1">
                {activeInvoice.items.map((it) => (
                  <div key={it.id} className="flex justify-between gap-2">
                    <span>
                      {it.quantity}x {it.description}
                    </span>
                    <span>{formatMoney(it.total_minor, currency)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatMoney(activeInvoice.subtotal_minor, currency)}</span>
                </div>
                {activeInvoice.discount_minor > 0 ? (
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span>-{formatMoney(activeInvoice.discount_minor, currency)}</span>
                  </div>
                ) : null}
                {activeInvoice.service_charge_minor > 0 ? (
                  <div className="flex justify-between">
                    <span>{data.settings.serviceChargeLabel}</span>
                    <span>{formatMoney(activeInvoice.service_charge_minor, currency)}</span>
                  </div>
                ) : null}
                {activeInvoice.tax_minor > 0 ? (
                  <div className="flex justify-between">
                    <span>Tax</span>
                    <span>{formatMoney(activeInvoice.tax_minor, currency)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-dashed pt-1 text-sm font-bold">
                  <span>TOTAL</span>
                  <span>{formatMoney(activeInvoice.total_minor, currency)}</span>
                </div>
              </div>
              {data.settings.receiptFooter ? (
                <p className="pt-2 text-center text-[11px]">{data.settings.receiptFooter}</p>
              ) : null}
              <DialogFooter className="print:hidden">
                <Button size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 size-3.5" />
                  Print
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
