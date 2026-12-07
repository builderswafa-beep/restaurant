"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, parseMoneyToMinor } from "@/lib/money";
import { createCouponAction, toggleCouponAction } from "../crm-actions";
import type { CouponRow } from "../crm-data";

export function CouponsView({
  slug,
  currency,
  coupons,
  canManage,
}: {
  slug: string;
  currency: string;
  coupons: CouponRow[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [desc, setDesc] = useState("");
  const [type, setType] = useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = useState("10");
  const [minOrder, setMinOrder] = useState("0");
  const [usageLimit, setUsageLimit] = useState("");
  const [pending, start] = useTransition();

  return (
    <div className="space-y-4">
      {canManage ? (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="mr-1.5 size-4" />
            New Coupon
          </Button>
        </div>
      ) : null}

      {coupons.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No coupons created yet.</CardContent></Card>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {coupons.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div>
                <p className="font-semibold tracking-wide">{c.code}</p>
                <p className="text-xs text-muted-foreground">
                  {c.discount_type === "percentage" ? `${(c.value / 100).toFixed(0)}% off` : `${formatMoney(c.value, currency)} off`}
                  {c.min_order_minor > 0 ? ` · Min ${formatMoney(c.min_order_minor, currency)}` : ""}
                  {c.description ? ` · ${c.description}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground tabular-nums">
                  Used {c.used_count}{c.usage_limit ? ` / ${c.usage_limit}` : ""}
                </span>
                <Badge variant={c.is_active ? "default" : "secondary"}>{c.is_active ? "Active" : "Paused"}</Badge>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const res = await toggleCouponAction(slug, c.id, !c.is_active);
                        if (!res.ok) toast.error(res.error);
                        else toast.success(res.message);
                      })
                    }
                  >
                    {c.is_active ? "Pause" : "Activate"}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Coupon</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="cpn-code">Code</Label><Input id="cpn-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="WELCOME10" /></div>
            <div className="space-y-1"><Label htmlFor="cpn-desc">Description</Label><Input id="cpn-desc" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="10% off first visit" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="cpn-type">Type</Label>
                <select id="cpn-type" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={type} onChange={(e) => setType(e.target.value as "percentage" | "fixed")}>
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed ({currency})</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="cpn-val">{type === "percentage" ? "Percent (e.g. 10)" : `Amount (${currency})`}</Label>
                <Input id="cpn-val" value={value} onChange={(e) => setValue(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label htmlFor="cpn-min">Min Order ({currency})</Label><Input id="cpn-min" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="cpn-limit">Usage Limit (optional)</Label><Input id="cpn-limit" type="number" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() => {
                const val = type === "percentage" ? Math.round(Number(value) * 100) : (parseMoneyToMinor(value, currency) ?? 0);
                const minOrd = parseMoneyToMinor(minOrder || "0", currency) ?? 0;
                start(async () => {
                  const res = await createCouponAction(slug, {
                    code,
                    description: desc,
                    discountType: type,
                    value: val,
                    minOrderMinor: minOrd,
                    usageLimit: usageLimit ? Number(usageLimit) : null,
                  });
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setCode(""); setOpen(false); }
                });
              }}
            >
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
