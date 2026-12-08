"use client";

import { Banknote, Clock, CreditCard, Smartphone, Zap, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type PayTiming = "now" | "later";
export type PayMethod = "upi" | "card" | "cash";
export type PaymentChoiceValue = { timing: PayTiming | null; method: PayMethod | null };

const TIMINGS: { value: PayTiming; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "now", label: "Pay now", hint: "A server comes to collect", icon: Zap },
  { value: "later", label: "Pay at the end", hint: "Settle before you leave", icon: Clock },
];
const METHODS: { value: PayMethod; label: string; icon: LucideIcon }[] = [
  { value: "upi", label: "UPI", icon: Smartphone },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "cash", label: "Cash", icon: Banknote },
];

export const PAY_METHOD_LABEL: Record<string, string> = { upi: "UPI", card: "Card", cash: "Cash" };

/** Two required questions shown in the cart: when the guest pays, and how. */
export function PaymentChoice({
  value,
  onChange,
  canCallForBill,
}: {
  value: PaymentChoiceValue;
  onChange: (next: PaymentChoiceValue) => void;
  canCallForBill: boolean;
}) {
  return (
    <fieldset className="grid gap-3 rounded-2xl border p-3.5">
      <legend className="px-1 text-sm font-semibold">How would you like to pay?</legend>
      <div role="radiogroup" aria-label="When you pay" className="grid grid-cols-2 gap-2">
        {TIMINGS.map((t) => {
          const selected = value.timing === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={t.label}
              onClick={() => onChange({ ...value, timing: t.value })}
              className={cn(
                "flex min-h-16 flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors",
                "focus-visible:ring-ring/60 outline-none focus-visible:ring-2",
                selected ? "border-transparent" : "bg-background/60 hover:bg-muted/60",
              )}
              style={
                selected
                  ? {
                      backgroundColor: "color-mix(in oklch, var(--brand) 12%, transparent)",
                      boxShadow: "inset 0 0 0 2px var(--brand)",
                    }
                  : undefined
              }
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <t.icon className="size-4" style={selected ? { color: "var(--brand)" } : undefined} />
                {t.label}
              </span>
              <span className="text-muted-foreground text-xs leading-snug">
                {t.value === "now" && !canCallForBill ? "Let your server know" : t.hint}
              </span>
            </button>
          );
        })}
      </div>
      <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-3 gap-2">
        {METHODS.map((m) => {
          const selected = value.method === m.value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ ...value, method: m.value })}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-full border text-sm font-medium transition-colors",
                "focus-visible:ring-ring/60 outline-none focus-visible:ring-2",
                selected ? "border-transparent text-white" : "bg-background/60 hover:bg-muted/60",
              )}
              style={selected ? { backgroundColor: "var(--brand)", color: "var(--brand-foreground)" } : undefined}
            >
              <m.icon className="size-4" />
              {m.label}
            </button>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">
        You pay your server directly. Nothing is charged on this phone.
      </p>
    </fieldset>
  );
}
