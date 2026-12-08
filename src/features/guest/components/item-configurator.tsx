"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/money";
import { lineKey, type CartLine } from "../cart";
import type { GuestMenuItem } from "../menu-data";

function hint(minSelect: number, maxSelect: number | null) {
  if (minSelect === 0)
    return maxSelect === null ? "Optional" : `Optional, up to ${maxSelect}`;
  if (maxSelect === minSelect)
    return minSelect === 1
      ? "Required, choose 1"
      : `Required, choose ${minSelect}`;
  return maxSelect === null
    ? `Choose at least ${minSelect}`
    : `Choose ${minSelect}–${maxSelect}`;
}

/** Variant, options, quantity and note for one item. Validation mirrors place_order; the server re-checks. */
export function ItemConfigurator({
  item,
  currency,
  onAdd,
  footerSlot,
}: {
  item: GuestMenuItem;
  currency: string;
  onAdd: (line: CartLine) => void;
  /** Where to render the quantity + Add bar, e.g. a footer pinned below a scrolling sheet. */
  footerSlot?: HTMLElement | null;
}) {
  const [variantId, setVariantId] = useState<string | null>(
    item.variants.find((v) => v.isDefault)?.id ?? item.variants[0]?.id ?? null,
  );
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [quantity, setQuantity] = useState(1);
  const [instructions, setInstructions] = useState("");
  const [showErrors, setShowErrors] = useState(false);

  const variant = item.variants.find((v) => v.id === variantId) ?? null;
  const base = variant ? variant.priceMinor : item.priceMinor;
  const addonIds = Object.values(picked).flat();
  const options = item.addonGroups.flatMap((g) => g.options);
  const addonSum = addonIds.reduce(
    (s, id) => s + (options.find((o) => o.id === id)?.priceMinor ?? 0),
    0,
  );
  const unit = base + addonSum;
  const groupError = (g: GuestMenuItem["addonGroups"][number]) => {
    const n = picked[g.id]?.length ?? 0;
    return n < g.minSelect || (g.maxSelect !== null && n > g.maxSelect);
  };
  const valid =
    item.addonGroups.every((g) => !groupError(g)) &&
    (item.variants.length === 0 || variant !== null);

  const toggle = (g: GuestMenuItem["addonGroups"][number], optionId: string) =>
    setPicked((p) => {
      const current = p[g.id] ?? [];
      if (current.includes(optionId))
        return { ...p, [g.id]: current.filter((id) => id !== optionId) };
      if (g.maxSelect === 1) return { ...p, [g.id]: [optionId] };
      if (g.maxSelect !== null && current.length >= g.maxSelect) return p;
      return { ...p, [g.id]: [...current, optionId] };
    });

  const add = () => {
    if (!valid) {
      setShowErrors(true);
      return;
    }
    const note = item.allowInstructions ? instructions.trim() : "";
    onAdd({
      key: lineKey(item.id, variant?.id ?? null, addonIds, note),
      itemId: item.id,
      name: item.name,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      addonIds,
      addonNames: addonIds.map(
        (id) => options.find((o) => o.id === id)?.name ?? "",
      ),
      quantity,
      unitMinor: unit,
      instructions: note,
      maxQuantity: item.maxQuantity,
    });
  };

  return (
    <div className="grid gap-5">
      {item.variants.length > 0 && (
        <fieldset>
          <legend className="mb-2 flex w-full items-baseline justify-between font-medium">
            Size{" "}
            <span className="text-muted-foreground text-xs font-normal">
              Required
            </span>
          </legend>
          <div className="divide-y rounded-xl border">
            {item.variants.map((v) => (
              <label
                key={v.id}
                className="hover:bg-muted/40 flex min-h-11 cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors"
              >
                <input
                  type="radio"
                  name={`variant-${item.id}`}
                  checked={variantId === v.id}
                  onChange={() => setVariantId(v.id)}
                  className="accent-primary size-4"
                />
                <span className="flex-1 font-medium">{v.name}</span>
                <span className="tabular font-semibold">
                  {formatMoney(v.priceMinor, currency)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {item.addonGroups.map((g) => {
        const single = g.maxSelect === 1;
        const error = showErrors && groupError(g);
        return (
          <fieldset key={g.id} aria-invalid={error || undefined}>
            <legend className="mb-2 flex w-full items-baseline justify-between font-medium">
              {g.name}
              <span
                className={
                  error
                    ? "text-destructive text-xs font-normal"
                    : "text-muted-foreground text-xs font-normal"
                }
              >
                {hint(g.minSelect, g.maxSelect)}
              </span>
            </legend>
            <div className="divide-y rounded-md border">
              {g.options.map((o) => (
                <label
                  key={o.id}
                  className="flex cursor-pointer items-center gap-3 px-3 py-2.5"
                >
                  <input
                    type={single ? "radio" : "checkbox"}
                    name={`group-${g.id}`}
                    checked={picked[g.id]?.includes(o.id) ?? false}
                    onChange={() => toggle(g, o.id)}
                    className="accent-primary size-4"
                  />
                  <span className="flex-1">{o.name}</span>
                  {o.priceMinor > 0 && (
                    <span className="tabular-nums">
                      +{formatMoney(o.priceMinor, currency)}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}

      {item.allowInstructions && (
        <label className="grid gap-1.5">
          <span className="font-medium">Special instructions</span>
          <Textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="e.g. less spicy, no onion"
          />
        </label>
      )}

      {(() => {
        const bar = (
          <div
            className={
              footerSlot
                ? "flex items-center gap-3"
                : "bg-background sticky bottom-0 flex items-center gap-3 border-t pt-3"
            }
          >
            <div className="bg-card/80 flex items-center rounded-xl border">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 rounded-xl"
                aria-label="Decrease quantity"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => q - 1)}
              >
                <Minus />
              </Button>
              <motion.span
                key={quantity}
                initial={{ scale: 0.75, opacity: 0.6 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 450, damping: 20 }}
                className="w-8 text-center font-semibold tabular-nums"
                aria-live="polite"
              >
                {quantity}
              </motion.span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 rounded-xl"
                aria-label="Increase quantity"
                disabled={quantity >= item.maxQuantity}
                onClick={() => setQuantity((q) => q + 1)}
              >
                <Plus />
              </Button>
            </div>
            <Button type="button" className="h-11 flex-1 rounded-xl font-semibold" size="lg" onClick={add}>
              Add · {formatMoney(unit * quantity, currency)}
            </Button>
          </div>
        );
        return footerSlot ? createPortal(bar, footerSlot) : bar;
      })()}
    </div>
  );
}
