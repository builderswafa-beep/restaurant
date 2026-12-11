"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, minorToInput, parseMoneyToMinor } from "@/lib/money";
import type { WelcomeCreditConfig } from "@/features/customer-account/welcome-config";
import { updateWelcomeCreditAction } from "../crm-actions";

/** Owner settings for the one-time credit guests get when they sign up after a paid visit. */
export function WelcomeCreditSettings({ slug, currency, config }: { slug: string; currency: string; config: WelcomeCreditConfig }) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [amount, setAmount] = useState(minorToInput(config.amount_minor, currency));
  const [minBill, setMinBill] = useState(minorToInput(config.min_bill_minor, currency));
  const [expiry, setExpiry] = useState(config.expiry_days === null ? "" : String(config.expiry_days));
  const [pending, start] = useTransition();

  const amountMinor = parseMoneyToMinor(amount, currency);
  const minBillMinor = minBill.trim() === "" ? 0 : parseMoneyToMinor(minBill, currency);

  function save() {
    if (!amountMinor) return toast.error("Enter the credit amount.");
    if (minBillMinor === null) return toast.error("Enter a valid minimum bill.");
    const days = expiry.trim() === "" ? null : Number(expiry);
    start(async () => {
      const res = await updateWelcomeCreditAction(slug, { enabled, amountMinor, minBillMinor, expiryDays: days });
      if (!res.ok) toast.error(res.error);
      else toast.success(res.message);
    });
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Welcome Credit</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          After paying, guests are invited to sign up with their phone. New members get this credit once, to use on a later
          visit. The cashier applies it in POS after linking the customer to the bill.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Give new members a welcome credit
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="wc-amount" className="text-xs">Credit ({currency})</Label>
            <Input id="wc-amount" className="w-32" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wc-min" className="text-xs">Minimum bill ({currency})</Label>
            <Input id="wc-min" className="w-32" inputMode="decimal" value={minBill} onChange={(e) => setMinBill(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wc-expiry" className="text-xs">Expires after (days)</Label>
            <Input id="wc-expiry" className="w-32" type="number" min="1" max="3650" step="1" placeholder="Never" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </div>
          <Button size="sm" disabled={pending} onClick={save}>
            Save
          </Button>
        </div>
        {amountMinor ? (
          <p className="text-xs text-muted-foreground">
            New members get {formatMoney(amountMinor, currency)}
            {minBillMinor ? ` on a bill of ${formatMoney(minBillMinor, currency)} or more` : ""}
            {expiry.trim() ? `, valid for ${expiry} days` : ", with no expiry"}. Changes apply to credits given from now on.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
