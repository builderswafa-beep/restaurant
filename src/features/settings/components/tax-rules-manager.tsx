"use client";

import { useState, useTransition } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import { taxRuleSchema, type TaxRuleInput } from "@/lib/validation/menu";
import { saveTaxRuleAction, setTaxRuleActiveAction } from "../tax-actions";

export type TaxRuleRow = {
  id: string;
  name: string;
  ratePercent: number;
  components: { name: string; ratePercent: number }[];
  hsnSacCode: string;
  isDefault: boolean;
  isActive: boolean;
  itemCount: number;
};

const num = { setValueAs: (v: unknown) => (v === "" || v === null ? NaN : Number(v)) };

function TaxDialog({ slug, rule, onClose }: { slug: string; rule: TaxRuleRow | null; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TaxRuleInput>({
    resolver: zodResolver(taxRuleSchema),
    defaultValues: rule
      ? { name: rule.name, ratePercent: rule.ratePercent, components: rule.components, hsnSacCode: rule.hsnSacCode, isDefault: rule.isDefault }
      : { name: "", ratePercent: 0, components: [], hsnSacCode: "", isDefault: false },
  });
  const components = useFieldArray({ control: form.control, name: "components" });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveTaxRuleAction(slug, rule?.id ?? null, values);
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        onClose();
      } else {
        setError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? `Edit ${rule.name}` : "New tax rule"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={error} />
          <div className="grid grid-cols-[1fr_8rem] gap-4">
            <Field id="tax-name" label="Name" error={errors.name?.message} description="Printed on bills, e.g. “GST 5%”.">
              <Input id="tax-name" autoFocus {...form.register("name")} />
            </Field>
            <Field id="tax-rate" label="Total rate (%)" error={errors.ratePercent?.message}>
              <Input id="tax-rate" type="number" step="0.01" min={0} max={100} {...form.register("ratePercent", num)} />
            </Field>
          </div>
          <Field id="tax-hsn" label="HSN/SAC code (optional)" error={errors.hsnSacCode?.message}>
            <Input id="tax-hsn" {...form.register("hsnSacCode")} />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Components (optional)</legend>
            <p className="text-muted-foreground text-xs">Split the rate for invoices, e.g. CGST 2.5% + SGST 2.5%. Components must add up to the total.</p>
            {errors.components?.message && <p className="text-destructive text-xs">{errors.components.message}</p>}
            {errors.components?.root?.message && <p className="text-destructive text-xs">{errors.components.root.message}</p>}
            {components.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[1fr_8rem_auto] gap-2">
                <Input aria-label={`Component ${i + 1} name`} placeholder="CGST" {...form.register(`components.${i}.name`)} />
                <Input aria-label={`Component ${i + 1} rate`} type="number" step="0.01" placeholder="2.5" {...form.register(`components.${i}.ratePercent`, num)} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove component ${i + 1}`} onClick={() => components.remove(i)}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={components.fields.length >= 4} onClick={() => components.append({ name: "", ratePercent: 0 })}>
              <Plus /> Add component
            </Button>
          </fieldset>
          <Controller
            control={form.control}
            name="isDefault"
            render={({ field }) => (
              <label className="flex items-center justify-between gap-4 rounded-md border p-3 text-sm">
                <span>
                  <span className="block font-medium">Default rule</span>
                  <span className="text-muted-foreground text-xs">Used for items that don&apos;t have their own tax rule.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {rule ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TaxRulesManager({ slug, rules, canEdit }: { slug: string; rules: TaxRuleRow[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<TaxRuleRow | "new" | null>(null);
  const [pending, startTransition] = useTransition();
  const toggle = (r: TaxRuleRow, active: boolean) =>
    startTransition(async () => {
      const result = await setTaxRuleActiveAction(slug, r.id, active);
      if (result.ok) toast.success(result.message ?? "Saved.");
      else toast.error(result.error);
    });

  return (
    <div className="grid max-w-3xl gap-4">
      <p className="text-muted-foreground text-sm">
        Tax is calculated on the server when an order is placed, using each item&apos;s rule (or the default). Whether menu prices already
        include tax is set on the Operations tab.
      </p>
      {canEdit && (
        <Button className="justify-self-start" onClick={() => setEditing("new")}>
          <Plus /> New tax rule
        </Button>
      )}
      {rules.length === 0 ? (
        <EmptyState title="No tax rules yet" description="Add the rates that apply to your menu, then pick a default." />
      ) : (
        <ul className="divide-y rounded-lg border">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  {r.name}
                  {r.isDefault && <Badge>Default</Badge>}
                  {!r.isActive && <Badge variant="outline">Inactive</Badge>}
                </p>
                <p className="text-muted-foreground text-xs">
                  {r.ratePercent}%
                  {r.components.length > 0 && ` (${r.components.map((c) => `${c.name} ${c.ratePercent}%`).join(" + ")})`}
                  {r.hsnSacCode && ` · HSN/SAC ${r.hsnSacCode}`} · {r.itemCount} {r.itemCount === 1 ? "item" : "items"}
                </p>
              </div>
              {canEdit && (
                <>
                  <Switch checked={r.isActive} disabled={pending} aria-label={`${r.name} active`} onCheckedChange={(v) => toggle(r, v)} />
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                    <Pencil />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <TaxDialog slug={slug} rule={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
