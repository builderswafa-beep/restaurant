"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, KeyRound, Loader2, Mail, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  joinRestaurantAction,
  passwordSignInAction,
  sendCustomerOtpAction,
  verifyCustomerOtpAction,
  type ClaimResult,
} from "../actions";
import { formatContact } from "../contact";
import { cn } from "@/lib/utils";

const brandButton = { background: "var(--brand)", color: "var(--brand-foreground, #fff)" };

/**
 * Customer sign-in by mobile number (SMS code) or email (emailed code or link).
 * Signing up and logging in are the same step. With a restaurant the server also
 * links the visit just paid for and decides the credit; without one (the /me page)
 * it only signs in.
 */
export function CustomerSignIn({
  slug,
  restaurantName,
  signedInAs = null,
  nextPath,
  onJoined,
}: {
  /** null on the /me page: sign in without joining a restaurant. */
  slug: string | null;
  restaurantName: string | null;
  /** Set when this device is already signed in (joining needs no new code). */
  signedInAs?: string | null;
  /** Where the email sign-in link should land. */
  nextPath?: string;
  onJoined: (result: ClaimResult | null) => void;
}) {
  const [method, setMethod] = useState<"phone" | "email">("phone");
  const [pending, start] = useTransition();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [useOther, setUseOther] = useState(false);
  const [withPassword, setWithPassword] = useState(false);
  const [password, setPassword] = useState("");

  const profile = { fullName: name.trim() || undefined, marketingConsent: consent };

  function sendCode() {
    setError(null);
    start(async () => {
      const res = await sendCustomerOtpAction(phoneInput, nextPath ?? (slug ? `/r/${slug}/account` : "/me"));
      if (!res.ok) return setError(res.error);
      setPhone(res.data.contact);
      setCode("");
      setStep("code");
    });
  }

  function signInWithPassword() {
    setError(null);
    start(async () => {
      const res = await passwordSignInAction(slug, phoneInput, password, profile);
      if (!res.ok) return setError(res.error);
      setPassword("");
      onJoined(res.data);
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
    if (!slug) return;
    start(async () => {
      const res = await joinRestaurantAction(slug, profile);
      if (!res.ok) {
        setUseOther(true);
        return setError(res.error);
      }
      onJoined(res.data);
    });
  }

  const extras = slug ? (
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
  ) : null;

  if (slug && signedInAs && !useOther) {
    return (
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        <p className="text-sm">
          You&apos;re signed in as <strong>{formatContact(signedInAs)}</strong>.
        </p>
        {extras}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        <Button type="submit" size="lg" className="h-12 rounded-2xl font-semibold" style={brandButton} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Join {restaurantName}
        </Button>
        <button type="button" className="text-muted-foreground text-xs underline underline-offset-2" onClick={() => setUseOther(true)}>
          Use a different number or email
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
          <ArrowLeft className="size-3.5" /> {phone.includes("@") ? "Change email" : "Change number"}
        </button>
        <div className="grid gap-1.5">
          <Label htmlFor="cust-code">Code sent to {formatContact(phone)}</Label>
          {phone.includes("@") && (
            <p className="text-muted-foreground text-xs">Check your inbox (and spam). You can also just tap the link in the email.</p>
          )}
          <Input
            id="cust-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))}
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
          {slug ? "Verify and continue" : "Verify and sign in"}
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
        if (withPassword) signInWithPassword();
        else sendCode();
      }}
    >
      <div role="tablist" aria-label="Sign in with" className="bg-muted grid grid-cols-2 gap-1 rounded-xl p-1 text-sm">
        {(["phone", "email"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={method === m}
            onClick={() => {
              setMethod(m);
              setPhoneInput("");
              setError(null);
            }}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg font-medium transition-colors",
              method === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m === "phone" ? <Smartphone className="size-4" aria-hidden /> : <Mail className="size-4" aria-hidden />}
            {m === "phone" ? "Mobile" : "Email"}
          </button>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="cust-contact">{method === "phone" ? "Mobile number" : "Email address"}</Label>
        <div className="relative">
          {method === "phone" ? (
            <Smartphone className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
          ) : (
            <Mail className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
          )}
          <Input
            id="cust-contact"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            inputMode={method === "phone" ? "tel" : "email"}
            type={method === "phone" ? "tel" : "email"}
            autoComplete={method === "phone" ? "tel" : "email"}
            placeholder={method === "phone" ? "98765 43210" : "you@example.com"}
            className="h-12 rounded-xl pl-9 text-base"
          />
        </div>
        {!withPassword && (
          <p className="text-muted-foreground text-xs">
            {method === "phone" ? "We'll text you a code." : "We'll email you a code."} New here? This creates your account.
          </p>
        )}
      </div>
      {withPassword && (
        <div className="grid gap-1.5">
          <Label htmlFor="cust-password">Password</Label>
          <div className="relative">
            <KeyRound className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
            <Input
              id="cust-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              maxLength={128}
              className="h-12 rounded-xl pl-9 text-base"
            />
          </div>
        </div>
      )}
      {withPassword && extras}
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <Button
        type="submit"
        size="lg"
        className="h-12 rounded-2xl font-semibold"
        style={brandButton}
        disabled={pending || phoneInput.trim().length < (method === "phone" ? 8 : 5) || (withPassword && !password)}
      >
        {pending && <Loader2 className="animate-spin" />}
        {withPassword ? "Sign in" : "Send code"}
      </Button>
      <button
        type="button"
        className="text-muted-foreground text-sm underline underline-offset-4"
        onClick={() => {
          setWithPassword((v) => !v);
          setPassword("");
          setError(null);
        }}
      >
        {withPassword ? "Send me a code instead" : "I have a password"}
      </button>
    </form>
  );
}
