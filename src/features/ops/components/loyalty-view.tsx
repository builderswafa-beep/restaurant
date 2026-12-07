"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Award } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, minorToInput, parseMoneyToMinor } from "@/lib/money";
import { adjustLoyaltyAction, updateLoyaltyConfigAction } from "../crm-actions";
import type { LoyaltyConfig } from "../loyalty-config";
import type { CustomerRow, LoyaltyTxRow } from "../crm-data";

export function LoyaltyView({
  slug,
  currency,
  customers,
  transactions,
  config,
  canManage,
  canConfigure,
}: {
  slug: string;
  currency: string;
  customers: CustomerRow[];
  transactions: LoyaltyTxRow[];
  config: LoyaltyConfig;
  canManage: boolean;
  canConfigure: boolean;
}) {
  // Falls back to the first customer, so it stays valid when the first customer is added later.
  const [customerIdChoice, setCustomerId] = useState("");
  const customerId = customers.some((x) => x.id === customerIdChoice) ? customerIdChoice : (customers[0]?.id ?? "");
  const [kind, setKind] = useState<"earn" | "redeem" | "adjust">("earn");
  const [points, setPoints] = useState("50");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Program Status</CardTitle></CardHeader>
          <CardContent><Badge variant={config.enabled ? "default" : "secondary"}>{config.enabled ? "Enabled" : "Disabled"}</Badge></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Earn Rate</CardTitle></CardHeader>
          <CardContent className="text-lg font-semibold">{config.points_per_100_minor} pt per {formatMoney(100, currency)} paid</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Redeem Value</CardTitle></CardHeader>
          <CardContent className="text-lg font-semibold">
            {formatMoney(config.redeem_value_minor, currency)} per point
            {config.min_redeem_points > 0 ? (
              <span className="block text-xs font-normal text-muted-foreground">Minimum {config.min_redeem_points} points per bill</span>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {canConfigure ? <ProgramSettings slug={slug} currency={currency} config={config} /> : null}

      {canManage && customers.length > 0 ? (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Award or Redeem Points</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="loy-customer" className="text-xs">Customer</Label>
              <select id="loy-customer" className="h-9 rounded-md border bg-background px-2 text-sm" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name ?? c.phone ?? c.email} ({c.loyalty_points} pts)</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="loy-action" className="text-xs">Action</Label>
              <select id="loy-action" className="h-9 rounded-md border bg-background px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value as "earn" | "redeem" | "adjust")}>
                <option value="earn">Earn (+)</option>
                <option value="redeem">Redeem (-)</option>
                <option value="adjust">Adjust (+/-)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="loy-points" className="text-xs">Points</Label>
              <Input id="loy-points" className="w-24" type="number" value={points} onChange={(e) => setPoints(e.target.value)} />
            </div>
            <div className="space-y-1 flex-1 min-w-[160px]">
              <Label htmlFor="loy-note" className="text-xs">Note</Label>
              <Input id="loy-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Birthday bonus" />
            </div>
            <Button
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await adjustLoyaltyAction(slug, customerId, kind, Number(points), note);
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setNote(""); }
                })
              }
            >
              <Award className="mr-1.5 size-4" />
              Apply
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Recent Loyalty Ledger</CardTitle></CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No loyalty transactions yet.</p>
          ) : (
            <div className="divide-y">
              {transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <span className="font-medium">{tx.customer_name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{tx.kind}{tx.note ? ` · ${tx.note}` : ""}</span>
                  </div>
                  <span className={tx.points > 0 ? "font-semibold text-emerald-600 tabular-nums" : "font-semibold text-destructive tabular-nums"}>
                    {tx.points > 0 ? `+${tx.points}` : tx.points} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ProgramSettings({ slug, currency, config }: { slug: string; currency: string; config: LoyaltyConfig }) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [rate, setRate] = useState(String(config.points_per_100_minor));
  const [value, setValue] = useState(minorToInput(config.redeem_value_minor, currency));
  const [min, setMin] = useState(String(config.min_redeem_points));
  const [pending, start] = useTransition();

  const valueMinor = parseMoneyToMinor(value, currency);
  const rateNum = Number(rate);
  // Effective reward: what a customer gets back for every 100.00 spent.
  const backPer100 =
    valueMinor && Number.isFinite(rateNum) && rateNum > 0 ? Math.round(rateNum * 100 * valueMinor) : null;

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Program Settings</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Customers earn and redeem points
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="loy-rate" className="text-xs">Points per {formatMoney(100, currency)} paid</Label>
            <Input id="loy-rate" className="w-32" type="number" min="0.01" max="100" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="loy-value" className="text-xs">Value of 1 point ({currency})</Label>
            <Input id="loy-value" className="w-32" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="loy-min" className="text-xs">Minimum points to redeem</Label>
            <Input id="loy-min" className="w-32" type="number" min="0" step="1" value={min} onChange={(e) => setMin(e.target.value)} />
          </div>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (!valueMinor) {
                  toast.error("Enter what one point is worth.");
                  return;
                }
                const res = await updateLoyaltyConfigAction(slug, {
                  enabled,
                  pointsPer100Minor: rateNum,
                  redeemValueMinor: valueMinor,
                  minRedeemPoints: Number(min),
                });
                if (!res.ok) toast.error(res.error);
                else toast.success(res.message);
              })
            }
          >
            Save
          </Button>
        </div>
        {backPer100 !== null ? (
          <p className="text-xs text-muted-foreground">
            Customers get {formatMoney(backPer100, currency)} back in points for every {formatMoney(10000, currency)} they spend
            ({(backPer100 / 100).toFixed(2)}%).
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
