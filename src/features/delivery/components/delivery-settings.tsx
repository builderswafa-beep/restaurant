"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Copy, Loader2, RefreshCw, Send, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field, FormError } from "@/components/forms/field";
import type { ActionResult, FieldErrors } from "@/lib/actions";
import {
  connectWebhooksAction,
  deleteDeliveryLinkAction,
  pushDeliveryStatusesAction,
  retryDeliveryEventAction,
  saveDeliveryLinkAction,
  saveDeliverySettingsAction,
  syncDeliveryStockAction,
} from "../actions";

export type DeliverySettingsData = {
  integration: {
    branchId: string;
    bizId: string;
    locationRefId: string;
    apiBaseUrl: string;
    apiUsername: string;
    apiKeySet: boolean;
    enabled: boolean;
    autoAccept: boolean;
    webhookSecretSetAt: string | null;
    webhooksRegistered: boolean;
    lastOrderAt: string | null;
  } | null;
  branches: { id: string; name: string }[];
  links: { id: string; kind: "item" | "option"; externalRef: string; externalTitle: string | null; targetLabel: string }[];
  targets: { value: string; label: string; kind: "item" | "option" }[];
  events: { id: string; createdAt: string; externalOrderId: string | null; status: string; error: string | null; eventType: string }[];
  outbox: { pending: number; failed: { id: string; status: string; error: string | null; channelOrderId: string | null }[] };
};

const selectClass = "border-input bg-background h-9 w-full rounded-md border px-2 text-sm";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "never");

function useRun() {
  const [pending, start] = useTransition();
  const run = <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (data: T) => void, onFail?: (error: string, fieldErrors?: FieldErrors) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        onOk?.(r.data);
      } else {
        toast.error(r.error);
        onFail?.(r.error, r.fieldErrors);
      }
    });
  return { pending, run };
}

export function DeliverySettings({ slug, data }: { slug: string; data: DeliverySettingsData }) {
  return (
    <div className="grid gap-6">
      <ConnectionCard slug={slug} data={data} />
      <WebhookCard slug={slug} data={data} />
      <LinksCard slug={slug} data={data} />
      <ActivityCard slug={slug} data={data} />
    </div>
  );
}

function ConnectionCard({ slug, data }: { slug: string; data: DeliverySettingsData }) {
  const i = data.integration;
  const { pending, run } = useRun();
  const [form, setForm] = useState({
    branchId: i?.branchId ?? data.branches[0]?.id ?? "",
    bizId: i?.bizId ?? "",
    locationRefId: i?.locationRefId ?? "",
    apiBaseUrl: i?.apiBaseUrl ?? "https://pos-int.urbanpiper.com",
    apiUsername: i?.apiUsername ?? "",
    apiKey: "",
    enabled: i?.enabled ?? false,
    autoAccept: i?.autoAccept ?? false,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => errors[k]?.[0];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Swiggy &amp; Zomato (UrbanPiper)
          {i?.enabled ? <Badge>Connected</Badge> : <Badge variant="secondary">Off</Badge>}
        </CardTitle>
        <CardDescription>
          Swiggy and Zomato orders reach Dinezoq through your UrbanPiper account. UrbanPiper sends the Biz ID, store ref id, API username and API
          key after onboarding (pos.support@urbanpiper.com). The API key is stored on the server only and is never shown again.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({});
            setFormError(null);
            run(
              () => saveDeliverySettingsAction(slug, form),
              () => set("apiKey", ""),
              (error, fieldErrors) => {
                setFormError(error);
                setErrors(fieldErrors ?? {});
              },
            );
          }}
        >
          <FormError message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="up-biz" label="UrbanPiper Biz ID" error={err("bizId")}>
              <Input id="up-biz" inputMode="numeric" value={form.bizId} onChange={(e) => set("bizId", e.target.value)} />
            </Field>
            <Field id="up-store" label="Store ref id" error={err("locationRefId")} description="The store's ref id in UrbanPiper (the store merchant_ref_id).">
              <Input id="up-store" value={form.locationRefId} onChange={(e) => set("locationRefId", e.target.value)} />
            </Field>
            {data.branches.length > 1 && (
              <Field id="up-branch" label="Branch that cooks these orders" error={err("branchId")}>
                <select id="up-branch" className={selectClass} value={form.branchId} onChange={(e) => set("branchId", e.target.value)}>
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              id="up-base"
              label="API address"
              error={err("apiBaseUrl")}
              description="Test: https://pos-int.urbanpiper.com. Use the live address UrbanPiper gives you when you go live."
            >
              <Input id="up-base" value={form.apiBaseUrl} onChange={(e) => set("apiBaseUrl", e.target.value)} />
            </Field>
            <Field id="up-user" label="API username" error={err("apiUsername")}>
              <Input id="up-user" autoComplete="off" value={form.apiUsername} onChange={(e) => set("apiUsername", e.target.value)} />
            </Field>
            <Field id="up-key" label="API key" error={err("apiKey")} description={i?.apiKeySet ? "A key is saved. Leave blank to keep it." : "Not saved yet."}>
              <Input id="up-key" type="password" autoComplete="new-password" value={form.apiKey} onChange={(e) => set("apiKey", e.target.value)} />
            </Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
            <span>
              <span className="font-medium">Receive Swiggy &amp; Zomato orders</span>
              <span className="text-muted-foreground block text-xs">Orders go to the kitchen display and a draft bill opens in POS &amp; Billing.</span>
            </span>
            <Switch checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} />
          </label>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
            <span>
              <span className="font-medium">Accept orders automatically</span>
              <span className="text-muted-foreground block text-xs">Off: the kitchen accepts or rejects each order, and the platform is told.</span>
            </span>
            <Switch checked={form.autoAccept} onCheckedChange={(v) => set("autoAccept", v)} />
          </label>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function WebhookCard({ slug, data }: { slug: string; data: DeliverySettingsData }) {
  const i = data.integration;
  const { pending, run } = useRun();
  const [shown, setShown] = useState<{ url: string; header: string; secret: string; registered: boolean; registerError: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Order webhooks</CardTitle>
        <CardDescription>
          UrbanPiper sends each new order and every status change to Dinezoq. Its calls are not signed, so Dinezoq gives it a secret header
          and refuses calls without it.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p>
          Secret: {i?.webhookSecretSetAt ? <>created {when(i.webhookSecretSetAt)}</> : "not created yet"}
          {i?.webhooksRegistered && " · registered with UrbanPiper"}
        </p>
        {shown && (
          <div className="bg-muted grid gap-2 rounded-lg p-3">
            {shown.registered ? (
              <p className="font-medium">Registered on UrbanPiper for new orders and status updates.</p>
            ) : (
              <p className="text-amber-700">
                {shown.registerError} You can add it by hand in UrbanPiper: webhook URL and custom header below, for the events
                &quot;order_placed&quot; and &quot;order_status_update&quot;.
              </p>
            )}
            <p className="break-all">
              URL: <code>{shown.url}</code>
            </p>
            <p className="break-all">
              Header <code>{shown.header}</code>: <code>{shown.secret}</code>
            </p>
            <p className="text-muted-foreground text-xs">This secret is shown once. Creating a new one stops the old one working.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="justify-self-start"
              onClick={() => {
                void navigator.clipboard.writeText(shown.secret).then(() => setCopied(true));
              }}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              Copy secret
            </Button>
          </div>
        )}
        <Button
          type="button"
          className="justify-self-start"
          disabled={pending || !i}
          onClick={() =>
            run(
              () => connectWebhooksAction(slug),
              (d) => {
                setCopied(false);
                setShown(d);
              },
            )
          }
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          {i?.webhookSecretSetAt ? "Create a new secret and re-register" : "Connect webhooks"}
        </Button>
        {!i && <p className="text-muted-foreground text-xs">Save the UrbanPiper details first.</p>}
      </CardContent>
    </Card>
  );
}

function LinksCard({ slug, data }: { slug: string; data: DeliverySettingsData }) {
  const { pending, run } = useRun();
  const [form, setForm] = useState({ kind: "item" as "item" | "option", externalRef: "", externalTitle: "", target: "" });
  const targets = data.targets.filter((t) => t.kind === form.kind);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Menu links</CardTitle>
        <CardDescription>
          Dinezoq prices every delivery order from your own menu. If the item ids in UrbanPiper are your Dinezoq ids, nothing is needed here.
          Otherwise link each UrbanPiper item (and size or add-on option) to your menu. An order with an unlinked item is held and listed
          below so you can link it and import it again.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <form
          className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr_1.5fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => saveDeliveryLinkAction(slug, form),
              () => setForm((f) => ({ ...f, externalRef: "", externalTitle: "", target: "" })),
            );
          }}
        >
          <Field id="ln-kind" label="Type">
            <select id="ln-kind" className={selectClass} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "item" | "option", target: "" })}>
              <option value="item">Item</option>
              <option value="option">Option</option>
            </select>
          </Field>
          <Field id="ln-ref" label="UrbanPiper ref id">
            <Input id="ln-ref" value={form.externalRef} onChange={(e) => setForm({ ...form, externalRef: e.target.value })} />
          </Field>
          <Field id="ln-title" label="Name there (optional)">
            <Input id="ln-title" value={form.externalTitle} onChange={(e) => setForm({ ...form, externalTitle: e.target.value })} />
          </Field>
          <Field id="ln-target" label="In your menu">
            <select id="ln-target" className={selectClass} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })}>
              <option value="">Choose…</option>
              {targets.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={pending || !form.externalRef || !form.target}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Link
          </Button>
        </form>
        {data.links.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {data.links.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                <Badge variant="secondary">{l.kind}</Badge>
                <span className="min-w-0 flex-1 truncate">
                  <code>{l.externalRef}</code>
                  {l.externalTitle && <> · {l.externalTitle}</>} → <strong>{l.targetLabel}</strong>
                </span>
                <Button type="button" size="icon" variant="ghost" aria-label="Remove link" disabled={pending} onClick={() => run(() => deleteDeliveryLinkAction(slug, l.id))}>
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No links yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

function ActivityCard({ slug, data }: { slug: string; data: DeliverySettingsData }) {
  const { pending, run } = useRun();
  const enabled = data.integration?.enabled ?? false;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity</CardTitle>
        <CardDescription>
          Last order received: {when(data.integration?.lastOrderAt ?? null)}. Status updates waiting for UrbanPiper: {data.outbox.pending}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={pending || !enabled} onClick={() => run(() => pushDeliveryStatusesAction(slug))}>
            <Send className="size-4" />
            Send status updates now
          </Button>
          <Button type="button" variant="outline" disabled={pending || !enabled} onClick={() => run(() => syncDeliveryStockAction(slug))}>
            <RefreshCw className="size-4" />
            Send stock to Swiggy &amp; Zomato
          </Button>
          {pending && <Loader2 className="size-4 animate-spin self-center" />}
        </div>
        <p className="text-muted-foreground text-xs">
          Stock: items or add-ons that are sold out or unpublished in Dinezoq are switched off on both apps; the rest are switched on.
        </p>
        {data.outbox.failed.length > 0 && (
          <div className="grid gap-1">
            <p className="font-medium">Status updates that failed</p>
            {data.outbox.failed.map((f) => (
              <p key={f.id} className="text-destructive text-xs">
                {f.status} for order {f.channelOrderId ?? ""}: {f.error}
              </p>
            ))}
          </div>
        )}
        <div className="grid gap-1">
          <p className="font-medium">Recent orders from UrbanPiper</p>
          {data.events.length === 0 ? (
            <p className="text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {data.events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Badge variant={e.status === "failed" ? "destructive" : "secondary"}>{e.status === "failed" ? "Not imported" : "Imported"}</Badge>
                  <span className="text-muted-foreground text-xs">{when(e.createdAt)}</span>
                  <span className="text-xs">UrbanPiper order {e.externalOrderId ?? "?"}</span>
                  {e.error && <span className="text-destructive w-full text-xs">{e.error}</span>}
                  {e.status === "failed" && (
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryDeliveryEventAction(slug, e.id))}>
                      Import again
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
