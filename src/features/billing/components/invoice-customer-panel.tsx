"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Award, Search, UserRound, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/money";
import { pointsEarned, type LoyaltyConfig } from "@/features/ops/loyalty-config";
import {
  redeemLoyaltyAction,
  searchCustomersAction,
  setInvoiceCustomerAction,
  type CustomerMatch,
} from "../actions";
import type { InvoiceRow } from "../data";
import { applyWalletCreditAction, walletCreditsAction, type WalletCreditForBill } from "../wallet-actions";

/**
 * The bill's customer: link one (so the bill earns points when paid) and spend their
 * points as a discount on a draft. All amounts are decided by the server; the numbers
 * shown here are previews.
 */
export function InvoiceCustomerPanel({
  slug,
  currency,
  invoice,
  loyalty,
  can,
}: {
  slug: string;
  currency: string;
  invoice: InvoiceRow;
  loyalty: LoyaltyConfig;
  can: { manageBilling: boolean; discount: boolean; viewCustomers: boolean };
}) {
  const [pending, start] = useTransition();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<CustomerMatch[] | null>(null);
  const [pointsInput, setPointsInput] = useState("");
  const [credits, setCredits] = useState<{ customerId: string; list: WalletCreditForBill[] } | null>(null);

  // A linked customer's welcome credit, for draft bills only.
  const walletCustomerId = invoice.status === "draft" ? invoice.customer_id : null;
  useEffect(() => {
    if (!walletCustomerId) return;
    let cancelled = false;
    walletCreditsAction(slug, walletCustomerId).then((res) => {
      if (!cancelled && res.ok) setCredits({ customerId: walletCustomerId, list: res.data });
    });
    return () => {
      cancelled = true;
    };
  }, [slug, walletCustomerId, invoice.discount_minor]);

  const editable = can.manageBilling && ["draft", "issued", "partially_paid"].includes(invoice.status);
  if (!invoice.customer_id && !(editable && can.viewCustomers)) return null;

  const pointsDiscount = invoice.discounts.find((d) => d.loyalty_points !== null) ?? null;
  const customer = invoice.customer;
  const balance = customer?.loyalty_points ?? 0;
  const remainingMinor = Math.max(0, invoice.subtotal_minor - invoice.discount_minor);
  const maxPoints = Math.min(balance, Math.floor(remainingMinor / Math.max(1, loyalty.redeem_value_minor)));
  const canRedeem =
    loyalty.enabled &&
    invoice.status === "draft" &&
    (can.discount || can.manageBilling) &&
    customer !== null &&
    pointsDiscount === null &&
    maxPoints > 0 &&
    maxPoints >= loyalty.min_redeem_points;
  const walletDiscount = invoice.discounts.find((d) => d.wallet_credit_id !== null) ?? null;
  const walletCredits = walletCustomerId && credits?.customerId === walletCustomerId ? credits.list : [];
  const canUseWallet = invoice.status === "draft" && (can.discount || can.manageBilling) && walletDiscount === null;
  const pointsNum = Number(pointsInput);
  const pointsValid = Number.isInteger(pointsNum) && pointsNum > 0;
  const showSearch = editable && can.viewCustomers && (searching || !invoice.customer_id);

  function search() {
    start(async () => {
      const res = await searchCustomersAction(slug, query);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setMatches(res.data);
    });
  }

  function link(customerId: string | null) {
    start(async () => {
      const res = await setInvoiceCustomerAction(slug, invoice.id, customerId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
      setSearching(false);
      setMatches(null);
      setQuery("");
    });
  }

  function applyCredit(credit: WalletCreditForBill) {
    start(async () => {
      const res = await applyWalletCreditAction(slug, invoice.id, credit.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
    });
  }

  function redeem(points: number) {
    start(async () => {
      const res = await redeemLoyaltyAction(slug, invoice.id, points);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
      setPointsInput("");
    });
  }

  return (
    <div className="space-y-2 rounded-lg border px-3 py-2.5 text-sm">
      {invoice.customer_id ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserRound className="size-4 text-muted-foreground" aria-hidden />
            {customer ? (
              <div>
                <p className="font-medium">{customer.full_name ?? customer.phone ?? customer.email ?? "Customer"}</p>
                <p className="text-xs text-muted-foreground">
                  {[customer.full_name ? customer.phone : null, `${customer.loyalty_points} points`].filter(Boolean).join(" · ")}
                </p>
              </div>
            ) : (
              <p className="font-medium">Customer linked</p>
            )}
          </div>
          {editable && pointsDiscount === null && walletDiscount === null ? (
            <div className="flex gap-1">
              {can.viewCustomers ? (
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pending} onClick={() => setSearching((v) => !v)}>
                  Change
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={pending}
                aria-label="Remove customer from the bill"
                onClick={() => link(null)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Link a customer so this bill {loyalty.enabled ? "earns loyalty points" : "is saved to their history"}.
        </p>
      )}

      {showSearch ? (
        <div className="space-y-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <Label htmlFor={`cust-search-${invoice.id}`} className="sr-only">
              Find customer by name, phone or email
            </Label>
            <Input
              id={`cust-search-${invoice.id}`}
              className="h-8"
              placeholder="Name, phone or email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button type="submit" size="sm" variant="outline" className="h-8" disabled={pending || query.trim().length < 2}>
              <Search className="mr-1 size-3.5" />
              Find
            </Button>
          </form>
          {matches !== null ? (
            matches.length === 0 ? (
              <p className="text-xs text-muted-foreground">No customers found. Add them on the Customers page.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {matches.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                    <span>
                      <span className="font-medium">{m.full_name ?? m.phone ?? m.email}</span>
                      <span className="ml-1.5 text-muted-foreground">
                        {[m.full_name ? m.phone : null, `${m.loyalty_points} pts`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={pending} onClick={() => link(m.id)}>
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      ) : null}

      {canRedeem ? (
        <form
          className="flex flex-wrap items-end gap-2 border-t pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pointsValid) redeem(pointsNum);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor={`redeem-${invoice.id}`} className="text-xs">
              Redeem points (max {maxPoints}
              {loyalty.min_redeem_points > 0 ? `, min ${loyalty.min_redeem_points}` : ""})
            </Label>
            <Input
              id={`redeem-${invoice.id}`}
              className="h-8 w-28"
              type="number"
              min={Math.max(1, loyalty.min_redeem_points)}
              max={maxPoints}
              step={1}
              value={pointsInput}
              onChange={(e) => setPointsInput(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" className="h-8" disabled={pending || !pointsValid}>
            <Award className="mr-1 size-3.5" />
            Redeem{pointsValid ? ` ${formatMoney(pointsNum * loyalty.redeem_value_minor, currency)}` : ""}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" disabled={pending} onClick={() => redeem(maxPoints)}>
            Use max
          </Button>
        </form>
      ) : loyalty.enabled && invoice.status === "draft" && customer && pointsDiscount === null && balance > 0 && maxPoints < Math.max(1, loyalty.min_redeem_points) ? (
        <p className="text-xs text-muted-foreground">
          At least {loyalty.min_redeem_points} points are needed to redeem.
        </p>
      ) : null}

      {walletDiscount ? (
        <p className="flex items-center gap-1.5 border-t pt-2 text-xs text-muted-foreground">
          <Wallet className="size-3.5" aria-hidden />
          Welcome credit of {formatMoney(walletDiscount.amount_minor, currency)} is on this bill.
        </p>
      ) : canUseWallet && walletCredits.length > 0 ? (
        <ul className="space-y-1.5 border-t pt-2">
          {walletCredits.map((c) => {
            const sameVisit =
              c.earned_invoice_id === invoice.id ||
              (c.earned_session_id !== null && c.earned_session_id === invoice.table_session_id);
            const belowMin = invoice.subtotal_minor < c.min_bill_minor;
            const usable = Math.min(c.amount_minor, remainingMinor);
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5">
                  <Wallet className="size-3.5 text-muted-foreground" aria-hidden />
                  <span>
                    <span className="font-medium">Welcome credit {formatMoney(c.amount_minor, currency)}</span>
                    <span className="ml-1.5 text-muted-foreground">
                      {sameVisit
                        ? "usable from the next visit"
                        : belowMin
                          ? `needs a bill of ${formatMoney(c.min_bill_minor, currency)}+`
                          : c.expires_at
                            ? `use by ${new Date(c.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                            : "no expiry"}
                    </span>
                  </span>
                </span>
                {!sameVisit && !belowMin && usable > 0 ? (
                  <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={pending} onClick={() => applyCredit(c)}>
                    Use {formatMoney(usable, currency)}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {loyalty.enabled && invoice.customer_id && ["draft", "issued", "partially_paid"].includes(invoice.status) ? (
        <p className="text-xs text-muted-foreground">
          Earns {pointsEarned(loyalty, invoice.total_minor)} points when paid.
        </p>
      ) : null}
    </div>
  );
}
