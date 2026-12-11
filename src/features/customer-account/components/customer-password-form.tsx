"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setCustomerPasswordAction } from "../actions";

/** Optional password so the customer can sign in without waiting for a code. */
export function CustomerPasswordForm() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">Set a password to sign in without waiting for a code.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          Set or change password
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await setCustomerPasswordAction(password, confirm);
          if (!res.ok) return setError(res.error);
          toast.success(res.message);
          setPassword("");
          setConfirm("");
          setOpen(false);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="cp-new">New password</Label>
          <Input id="cp-new" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 rounded-xl" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cp-confirm">Type it again</Label>
          <Input id="cp-confirm" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-11 rounded-xl" />
        </div>
      </div>
      <p className="text-muted-foreground text-xs">At least 10 characters, with letters and numbers. Codes keep working too.</p>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || password.length < 10} className="rounded-2xl">
          {pending && <Loader2 className="animate-spin" />}
          Save password
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
