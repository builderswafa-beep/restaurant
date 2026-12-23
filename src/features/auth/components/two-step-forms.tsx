"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Plus, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MAX_TWO_STEP_DEVICES, type TwoStepDevice } from "../two-step";
import {
  confirmTwoStepSetupAction,
  removeTwoStepDeviceAction,
  startTwoStepSetupAction,
  verifyTwoStepAction,
  type TwoStepSetup,
} from "../two-step-actions";

function CodeInput({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean }) {
  return (
    <Input
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^0-9 ]/g, ""))}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={7}
      autoFocus
      required
      aria-invalid={invalid}
      className="h-12 text-center text-xl tracking-[0.3em] tabular-nums"
    />
  );
}

/** The code screen after the password. */
export function TwoStepForm({ next }: { next: string }) {
  const [pending, startTransition] = useTransition();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await verifyTwoStepAction(code, next);
          if (result && !result.ok) {
            setError(result.error);
            setCode("");
          }
        });
      }}
    >
      <FormError message={error} />
      <Field id="code" label="6-digit code">
        <CodeInput id="code" value={code} onChange={setCode} invalid={!!error} />
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        Continue
      </Button>
    </form>
  );
}

/** Setup and device list on the account page. */
export function TwoStepDevices({ devices }: { devices: TwoStepDevice[] }) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TwoStepDevice | null>(null);
  const [pending, startTransition] = useTransition();
  const on = devices.length > 0;

  const remove = (device: TwoStepDevice) =>
    startTransition(async () => {
      const result = await removeTwoStepDeviceAction(device.id);
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
      setRemoving(null);
    });

  return (
    <div className="grid gap-6">
      <div className={`flex items-start gap-3 rounded-lg border p-4 ${on ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10"}`}>
        {on ? <ShieldCheck className="mt-0.5 size-5 shrink-0" /> : <ShieldAlert className="mt-0.5 size-5 shrink-0" />}
        <div className="text-sm">
          <p className="font-medium">{on ? "Two-step login is on" : "Two-step login is off"}</p>
          <p className="text-muted-foreground mt-0.5">
            {!on
              ? "Set it up to open the platform console."
              : devices.length === 1
                ? "Add a backup device too. If you lose your only phone, you can't sign in."
                : "You can sign in with a code from any device below."}
          </p>
          {on && (
            <Link href="/platform" className="mt-2 inline-block font-medium underline underline-offset-4">
              Open platform console
            </Link>
          )}
        </div>
      </div>

      {on && (
        <ul className="divide-y rounded-lg border">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-3">
              <Smartphone className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{d.name}</span>
                <span className="text-muted-foreground block text-xs">
                  Added {new Date(d.addedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}
                </span>
              </span>
              {devices.length > 1 && (
                <Button variant="outline" size="sm" onClick={() => setRemoving(d)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <AddDevice first={!on} onClose={() => setAdding(false)} />
      ) : (
        devices.length < MAX_TWO_STEP_DEVICES && (
          <Button className="w-fit" variant={on ? "outline" : "default"} onClick={() => setAdding(true)}>
            {on ? (
              <>
                <Plus /> Add a backup device
              </>
            ) : (
              "Set up two-step login"
            )}
          </Button>
        )
      )}

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Codes from this device will stop working for your account.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => removing && remove(removing)}>
              {pending && <Loader2 className="animate-spin" />}
              Remove device
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddDevice({ first, onClose }: { first: boolean; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(first ? "My phone" : "Backup phone");
  const [setup, setSetup] = useState<TwoStepSetup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      setError(null);
      if (!setup) {
        const result = await startTwoStepSetupAction(name);
        if (result.ok) setSetup(result.data);
        else setError(result.error);
        return;
      }
      const result = await confirmTwoStepSetupAction(setup.factorId, code);
      if (result.ok) {
        toast.success(result.message);
        onClose();
      } else {
        setError(result.error);
        setCode("");
      }
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-5 rounded-lg border p-4 sm:p-5">
      <FormError message={error} />
      {!setup ? (
        <>
          <p className="text-sm">
            First install an authenticator app on the phone, such as Google Authenticator or Microsoft Authenticator.
          </p>
          <Field id="device-name" label="Device name" description="So you can recognise it later.">
            <Input id="device-name" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
          </Field>
        </>
      ) : (
        <>
          <div className="grid gap-3">
            <p className="text-sm">In the app, add an account and scan this code:</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- a data: image made for this setup only */}
            <img src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-md border bg-white p-2" />
            <details className="text-sm">
              <summary className="text-muted-foreground cursor-pointer">Can&apos;t scan it? Type this key instead</summary>
              <code className="bg-muted mt-2 block rounded-md p-3 text-sm break-all select-all">{setup.secret}</code>
            </details>
            <p className="text-muted-foreground text-xs">Keep this code private. Anyone who scans it can make your login codes.</p>
          </div>
          <Field id="setup-code" label="Type the 6-digit code the app shows">
            <CodeInput id="setup-code" value={code} onChange={setCode} invalid={!!error} />
          </Field>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {setup ? "Turn on" : "Show QR code"}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
