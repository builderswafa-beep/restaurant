"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { updateCustomerProfileAction } from "../actions";
import { formatContact } from "../contact";
import type { CustomerAccount } from "../types";

/** The customer edits their own details. The contact they signed in with is verified and shown read-only. */
export function CustomerProfileForm({ slug, customer }: { slug: string; customer: CustomerAccount["customer"] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [fullName, setFullName] = useState(customer.full_name ?? "");
  const [birthday, setBirthday] = useState(customer.birthday ?? "");
  const [city, setCity] = useState(customer.city ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [birthdayOffers, setBirthdayOffers] = useState(customer.birthday_offers);
  const [error, setError] = useState<string | null>(null);
  const byPhone = customer.signed_in_with === "phone";
  const today = new Date().toISOString().slice(0, 10);

  function save() {
    setError(null);
    start(async () => {
      const res = await updateCustomerProfileAction(slug, { fullName, birthday, city, email, phone, birthdayOffers });
      if (!res.ok) return setError(res.error);
      toast.success(res.message);
      router.refresh();
    });
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="pf-name">Name</Label>
        <Input id="pf-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="name" className="h-11 rounded-xl" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pf-dob">Date of birth</Label>
          <Input id="pf-dob" type="date" value={birthday} max={today} min="1900-01-01" onChange={(e) => setBirthday(e.target.value)} autoComplete="bday" className="h-11 rounded-xl" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pf-city">City</Label>
          <Input id="pf-city" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} autoComplete="address-level2" placeholder="e.g. Kochi" className="h-11 rounded-xl" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pf-phone">Mobile number</Label>
          {byPhone ? (
            <p id="pf-phone" className="bg-muted/50 flex h-11 items-center rounded-xl border px-3 text-sm">
              {formatContact(customer.phone)} <span className="text-muted-foreground ml-auto text-xs">verified</span>
            </p>
          ) : (
            <Input id="pf-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="98765 43210" className="h-11 rounded-xl" />
          )}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pf-email">Email</Label>
          {!byPhone ? (
            <p id="pf-email" className="bg-muted/50 flex h-11 items-center truncate rounded-xl border px-3 text-sm">
              {customer.email} <span className="text-muted-foreground ml-auto pl-2 text-xs">verified</span>
            </p>
          ) : (
            <Input id="pf-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" className="h-11 rounded-xl" />
          )}
        </div>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Birthday treats and wishes</span>
        <Switch checked={birthdayOffers} onCheckedChange={setBirthdayOffers} />
      </label>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button type="submit" className="h-11 rounded-2xl font-semibold" style={{ background: "var(--brand)", color: "var(--brand-foreground, #fff)" }} disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        Save profile
      </Button>
    </form>
  );
}
