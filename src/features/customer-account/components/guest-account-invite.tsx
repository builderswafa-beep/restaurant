"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Award, Gift, PartyPopper, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/money";
import { customerStatusAction, type ClaimResult, type CustomerStatus } from "../actions";
import { CustomerSignIn } from "./customer-sign-in";

function creditTerms(status: CustomerStatus, currency: string): string {
  const w = status.welcome;
  if (!w) return "";
  return [
    "Use it on your next visit",
    w.min_bill_minor > 0 ? `on a bill of ${formatMoney(w.min_bill_minor, currency)} or more` : null,
    w.expiry_days ? `within ${w.expiry_days} days` : null,
  ]
    .filter(Boolean)
    .join(" ")
    .concat(".");
}

/**
 * After the bill is paid and the review card is done, invite the guest to sign up
 * (or log in) with their phone: their wallet credit, loyalty points and offers live there.
 * Shown once per device per visit; never to someone who is already a member.
 */
export function GuestAccountInvite({
  open,
  onOpenChange,
  slug,
  restaurantName,
  currency,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  restaurantName: string;
  currency: string;
}) {
  const [status, setStatus] = useState<CustomerStatus | null>(null);
  const [joined, setJoined] = useState<ClaimResult | null>(null);

  useEffect(() => {
    if (!open || status) return;
    let cancelled = false;
    customerStatusAction(slug)
      .then((s) => {
        if (cancelled) return;
        if (!s || s.member) onOpenChange(false);
        else setStatus(s);
      })
      .catch(() => onOpenChange(false));
    return () => {
      cancelled = true;
    };
  }, [open, status, slug, onOpenChange]);

  const accountHref = `/r/${slug}/account`;
  const credit = status?.welcome ? formatMoney(status.welcome.amount_minor, currency) : null;

  return (
    <Dialog open={open && status !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-3xl" style={{ ["--brand-foreground" as string]: "#fff" }}>
        {joined ? (
          <div className="grid gap-4 text-center">
            <span
              aria-hidden
              className="mx-auto flex size-14 items-center justify-center rounded-2xl text-white"
              style={{ background: "var(--brand)" }}
            >
              <PartyPopper className="size-7" />
            </span>
            <DialogHeader className="text-center sm:text-center">
              <DialogTitle className="font-display text-xl">You&apos;re in!</DialogTitle>
              <DialogDescription>
                {joined.creditGranted && joined.creditAmountMinor
                  ? `${formatMoney(joined.creditAmountMinor, currency)} is now in your wallet. Tell the cashier your phone number on your next visit to use it.`
                  : `Your visits, points and offers from ${restaurantName} are now in your account.`}
              </DialogDescription>
            </DialogHeader>
            <Button asChild size="lg" className="h-12 rounded-2xl font-semibold" style={{ background: "var(--brand)", color: "#fff" }}>
              <Link href={accountHref}>Open my account</Link>
            </Button>
          </div>
        ) : status ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle className="font-display text-xl">
                {credit ? `Get ${credit} for your next visit` : `Join ${restaurantName}`}
              </DialogTitle>
              <DialogDescription>
                Sign up or log in with your phone to keep your bills, points and offers in one place.
              </DialogDescription>
            </DialogHeader>
            <ul className="grid gap-2 text-sm">
              {credit && (
                <li className="flex gap-2.5">
                  <Wallet className="mt-0.5 size-4 shrink-0" style={{ color: "var(--brand)" }} aria-hidden />
                  <span>
                    <strong>{credit} added to your wallet</strong> when you sign up. {creditTerms(status, currency)}
                  </span>
                </li>
              )}
              {status.loyaltyEnabled && (
                <li className="flex gap-2.5">
                  <Award className="mt-0.5 size-4 shrink-0" style={{ color: "var(--brand)" }} aria-hidden />
                  <span>Your loyalty card starts today, with points for this bill.</span>
                </li>
              )}
              <li className="flex gap-2.5">
                <Gift className="mt-0.5 size-4 shrink-0" style={{ color: "var(--brand)" }} aria-hidden />
                <span>Members-only offers from {restaurantName}.</span>
              </li>
            </ul>
            <CustomerSignIn slug={slug} restaurantName={restaurantName} signedInAs={status.signedInAs} onJoined={setJoined} />
            <button type="button" className="text-muted-foreground text-xs underline-offset-2 hover:underline" onClick={() => onOpenChange(false)}>
              Not now
            </button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
