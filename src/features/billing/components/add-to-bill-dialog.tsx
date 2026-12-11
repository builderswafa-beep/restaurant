"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { formatMoney, parseMoneyToMinor } from "@/lib/money";
import { GuestMenuView } from "@/features/guest/components/guest-menu-view";
import type { GuestMenu } from "@/features/guest/menu-data";
import { addLine, cartCount, cartEstimate, setQuantity, type CartLine } from "@/features/guest/cart";
import { addToInvoiceAction } from "../actions";
import type { InvoiceRow } from "../data";

type Charge = { key: string; description: string; amount: string };

let chargeSeq = 0;
const newCharge = (): Charge => ({ key: `charge-${++chargeSeq}`, description: "", amount: "" });

/**
 * Cashier: add counter orders (menu items, priced on the server and sent to the
 * kitchen) and/or extra charges with a typed amount to a bill.
 */
export function AddToBillDialog({
  slug,
  currency,
  menu,
  pricesIncludeTax,
  invoice,
  canAddItems,
  open,
  onOpenChange,
  onAdded,
}: {
  slug: string;
  currency: string;
  menu: GuestMenu;
  pricesIncludeTax: boolean;
  invoice: InvoiceRow;
  canAddItems: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (invoiceId: string) => void;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [charges, setCharges] = useState<Charge[]>(() => [newCharge()]);
  const [pending, start] = useTransition();
  // One key per attempt (kept when a try fails), so a double tap or retry never adds the items twice.
  const [attemptKey, setAttemptKey] = useState<string | null>(null);

  const goesOnNewBill = invoice.status !== "draft" || invoice.split_group_id !== null;
  const filledCharges = charges.filter((c) => c.description.trim() || c.amount.trim());
  const chargeTotal = filledCharges.reduce((sum, c) => sum + (parseMoneyToMinor(c.amount, currency) ?? 0), 0);

  function reset() {
    setCart([]);
    setCharges([newCharge()]);
    setAttemptKey(null);
  }

  function submit() {
    const parsedCharges: { description: string; amount_minor: number }[] = [];
    for (const c of filledCharges) {
      const amount = parseMoneyToMinor(c.amount, currency);
      if (!c.description.trim()) {
        toast.error("Describe each extra charge, for example “Packing” or “Extra cheese”.");
        return;
      }
      if (amount === null || amount <= 0) {
        toast.error(`Enter an amount above zero for “${c.description.trim()}”.`);
        return;
      }
      parsedCharges.push({ description: c.description.trim(), amount_minor: amount });
    }
    if (cart.length === 0 && parsedCharges.length === 0) {
      toast.error("Add a menu item or an extra charge.");
      return;
    }
    const key = attemptKey ?? crypto.randomUUID();
    setAttemptKey(key);
    start(async () => {
      const res = await addToInvoiceAction(slug, invoice.id, {
        items: cart.map((l) => ({
          menu_item_id: l.itemId,
          variant_id: l.variantId,
          addon_ids: l.addonIds,
          quantity: l.quantity,
          instructions: l.instructions || undefined,
        })),
        charges: parsedCharges,
        idempotencyKey: key,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? "Added to the bill.");
      reset();
      onOpenChange(false);
      onAdded(res.data.invoiceId);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add to bill</DialogTitle>
          <DialogDescription>
            {goesOnNewBill
              ? `${invoice.invoice_number ?? "This bill"} is already issued, so its number and amount stay as they are. What you add here goes on a new bill for the same ${invoice.table_session_id ? "table" : "customer"}.`
              : "For things the customer orders at the counter. Menu items go to the kitchen and are priced from the menu."}
          </DialogDescription>
        </DialogHeader>

        {canAddItems ? (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Menu items</h3>
            <div className="max-h-72 overflow-y-auto rounded-2xl border">
              <GuestMenuView
                compact
                menu={menu}
                currency={currency}
                pricesIncludeTax={pricesIncludeTax}
                onAdd={(line) => setCart((prev) => addLine(prev, line))}
              />
            </div>
            {cart.length > 0 ? (
              <div className="divide-y rounded-2xl border">
                {cart.map((line) => (
                  <div key={line.key} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-medium">
                      {line.name}
                      {line.variantName ? ` (${line.variantName})` : ""}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        aria-label={`One less ${line.name}`}
                        onClick={() => setCart((c) => setQuantity(c, line.key, line.quantity - 1))}
                      >
                        <Minus className="size-3" />
                      </Button>
                      <span className="w-6 text-center tabular-nums">{line.quantity}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        aria-label={`One more ${line.name}`}
                        onClick={() => setCart((c) => setQuantity(c, line.key, line.quantity + 1))}
                      >
                        <Plus className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))}
                <p className="text-muted-foreground flex justify-between px-3 py-2 text-xs">
                  <span>{cartCount(cart)} item(s), estimated</span>
                  <span className="tabular-nums">{formatMoney(cartEstimate(cart), currency)}</span>
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Extra charge</h3>
          <p className="text-muted-foreground text-xs">
            Any other amount, for example packing or an item not on the menu. Added as typed, with no tax on top.
          </p>
          {charges.map((c, idx) => (
            <div key={c.key} className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                {idx === 0 ? <Label htmlFor={`charge-desc-${c.key}`}>Description</Label> : null}
                <Input
                  id={`charge-desc-${c.key}`}
                  placeholder="e.g. Packing"
                  maxLength={120}
                  value={c.description}
                  onChange={(e) =>
                    setCharges((all) => all.map((x) => (x.key === c.key ? { ...x, description: e.target.value } : x)))
                  }
                />
              </div>
              <div className="w-32 space-y-1">
                {idx === 0 ? <Label htmlFor={`charge-amt-${c.key}`}>Amount</Label> : null}
                <Input
                  id={`charge-amt-${c.key}`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={c.amount}
                  onChange={(e) =>
                    setCharges((all) => all.map((x) => (x.key === c.key ? { ...x, amount: e.target.value } : x)))
                  }
                />
              </div>
              {charges.length > 1 ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove this charge"
                  onClick={() => setCharges((all) => all.filter((x) => x.key !== c.key))}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {charges.length < 10 ? (
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => setCharges((all) => [...all, newCharge()])}>
              <Plus className="mr-1.5 size-3.5" />
              Another charge
            </Button>
          ) : null}
        </section>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-muted-foreground text-xs">
            Adding about {formatMoney(cartEstimate(cart) + chargeTotal, currency)}. The bill total is worked out on the server.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={pending} onClick={submit}>
              {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
              {goesOnNewBill ? "Add on new bill" : "Add to bill"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
