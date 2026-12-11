"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  joinRestaurantAction,
  sendCustomerOtpAction,
  verifyCustomerOtpAction,
  type ClaimResult,
} from "../actions";
import { formatPhone } from "../phone";

const brandButton = { background: "var(--brand)", color: "var(--brand-foreground, #fff)" };

/**
 * Phone sign-in for guests: number → SMS code → joined. Signing up and logging in
 * are the same step; the server links the visit just paid for and decides the credit.
 */
export function CustomerSignIn({
  slug,
  restaurantName,
  signedInPhone = null,
  onJoined,
}: {
  slug: string;
  restaurantName: string;
  /** Set when this device is already signed in with a phone (joining needs no new code). */
  signedInPhone?: string | null;
  onJoined: (result: ClaimResult) => void;
}) {
  const [pending, start] = useTransition();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [useOther, setUseOther] = useState(false);

  const profile = { fullName: name.trim() || undefined, marketingConsent: consent };

  function sendCode() {
    setError(null);
    start(async () => {
      const res = await sendCustomerOtpAction(phoneInput);
      if (!res.ok) return setError(res.error);
      setPhone(res.data.phone);
      setCode("");
      setStep("code");
    });
  }

  function verify() {
    setError(null);
    start(async () => {
      const res = await verifyCustomerOtpAction(slug, phone, code, profile);
      if (!res.ok) return setError(res.error);
      onJoined(res.data);
    });
  }

  function join() {
    setError(null);
    start(async () => {
      const res = await joinRestaurantAction(slug, profile);
      if (!res.ok) {
        setUseOther(true);
        return setError(res.error);
      }
      onJoined(res.data);
    });
  }

  const extras = (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="cust-name">Your name (optional)</Label>
        <Input id="cust-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" className="h-11 rounded-xl" />
      </div>
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
        <span className="text-muted-foreground">Send me offers from {restaurantName}. You can turn this off any time.</span>
      </label>
    </>
  );

  if (signedInPhone && !useOther) {
    return (
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        <p className="text-sm">
          You&apos;re signed in as <strong>{formatPhone(signedInPhone)}</strong>.
        </p>
        {extras}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        <Button type="submit" size="lg" className="h-12 rounded-2xl font-semibold" style={brandButton} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Join {restaurantName}
        </Button>
        <button type="button" className="text-muted-foreground text-xs underline underline-offset-2" onClick={() => setUseOther(true)}>
          Use a different number
        </button>
      </form>
    );
  }

  if (step === "code") {
    return (
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <button
          type="button"
          onClick={() => setStep("phone")}
          className="text-muted-foreground flex w-fit items-center gap-1 text-xs underline-offset-2 hover:underline"
        >
          <ArrowLeft className="size-3.5" /> Change number
        </button>
        <div className="grid gap-1.5">
          <Label htmlFor="cust-code">Code sent to {formatPhone(phone)}</Label>
          <Input
            id="cust-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            className="h-12 rounded-xl text-center font-mono text-xl tracking-[0.4em]"
          />
        </div>
        {extras}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        <Button type="submit" size="lg" className="h-12 rounded-2xl font-semibold" style={brandButton} disabled={pending || code.length < 4}>
          {pending && <Loader2 className="animate-spin" />}
          Verify and continue
        </Button>
        <button type="button" className="text-muted-foreground text-xs underline underline-offset-2" disabled={pending} onClick={sendCode}>
          Send a new code
        </button>
      </form>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        sendCode();
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="cust-phone">Mobile number</Label>
        <div className="relative">
          <Smartphone className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
          <Input
            id="cust-phone"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            inputMode="tel"
            autoComplete="tel"
            placeholder="98765 43210"
            className="h-12 rounded-xl pl-9 text-base"
          />
        </div>
        <p className="text-muted-foreground text-xs">We&apos;ll text you a code. New here? This creates your account.</p>
      </div>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <Button type="submit" size="lg" className="h-12 rounded-2xl font-semibold" style={brandButton} disabled={pending || phoneInput.trim().length < 8}>
        {pending && <Loader2 className="animate-spin" />}
        Send code
      </Button>
    </form>
  );
}
