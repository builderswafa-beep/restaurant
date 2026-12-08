"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Copy, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import { formatMoney } from "@/lib/money";
import type { GuestOffer } from "../menu-data";

export function offerText(o: GuestOffer, currency: string): string {
  const money = (minor: number) =>
    formatMoney(minor, currency).replace(/\.00$/, "");
  const pct = o.value / 100;
  let text =
    o.discountType === "percentage"
      ? `${Number.isInteger(pct) ? pct : pct.toFixed(1)}% off`
      : `${money(o.value)} off`;
  if (o.discountType === "percentage" && o.maxDiscountMinor)
    text += ` up to ${money(o.maxDiscountMinor)}`;
  if (o.minOrderMinor > 0) text += ` on ${money(o.minOrderMinor)}+`;
  return text;
}

/**
 * One slim strip above the menu with the restaurant's live coupon codes. With
 * several offers it rotates through them. Tapping copies the code; staff apply
 * it at billing.
 */
export function OfferStrip({
  offers,
  currency,
}: {
  offers: GuestOffer[];
  currency: string;
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (offers.length < 2) return;
    const t = window.setInterval(
      () => setIndex((i) => (i + 1) % offers.length),
      4000,
    );
    return () => window.clearInterval(t);
  }, [offers.length]);

  if (offers.length === 0) return null;
  const offer = offers[index % offers.length];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(offer.code);
      toast.success(`Code ${offer.code} copied`, {
        description: "Mention it to your server when you pay.",
      });
    } catch {
      toast.info(`Use code ${offer.code}`, {
        description: "Mention it to your server when you pay.",
      });
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="flex h-8 w-full items-center justify-center gap-2 overflow-hidden px-3 text-xs font-medium text-white"
      style={{ backgroundColor: "var(--brand)" }}
      aria-label={`Offer: ${offerText(offer, currency)}. Code ${offer.code}. Tap to copy.`}
      title={offer.description ?? undefined}
    >
      <TicketPercent className="size-3.5 shrink-0" aria-hidden />
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={offer.code}
          className="flex min-w-0 items-center gap-1.5"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={{ duration: 0.25 }}
        >
          <span className="truncate">{offerText(offer, currency)}</span>
          <span className="shrink-0 rounded border border-dashed border-white/70 px-1.5 font-mono leading-5 font-semibold tracking-wide">
            {offer.code}
          </span>
        </motion.span>
      </AnimatePresence>
      <Copy className="size-3 shrink-0 opacity-80" aria-hidden />
    </button>
  );
}
