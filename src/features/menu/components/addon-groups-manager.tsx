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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import { formatMoney } from "@/lib/money";
import { ADDON_GROUP_KINDS, ADDON_KIND_LABEL, addonGroupSchema, type AddonGroupInput } from "@/lib/validation/menu";
import { deleteAddonGroupAction, saveAddonGroupAction } from "../addon-actions";

export type AddonGroupRow = {
  id: string;
  name: string;
  kind: AddonGroupInput["kind"];
  minSelect: number;
  maxSelect: number | null;
  itemCount: number;
  options: { id: string; name: string; price: string; priceMinor: number; isAvailable: boolean }[];
};

function selectionRule(g: AddonGroupRow) {
  if (g.minSelect === 0 && g.maxSelect === null) return "Optional, any number";
  if (g.minSelect === 0) return `Optional, up to ${g.maxSelect}`;
  if (g.maxSelect === g.minSelect) return `Pick exactly ${g.minSelect}`;
  return g.maxSelect === null ? `Pick at least ${g.minSelect}` : `Pick ${g.minSelect}–${g.maxSelect}`;
}

function GroupDialog({ slug, group, onClose }: { slug: string; group: AddonGroupRow | null; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<AddonGroupInput>({
    resolver: zodResolver(addonGroupSchema),
    defaultValues: group
      ? {
          name: group.name,
          kind: group.kind,
          minSelect: group.minSelect,
          maxSelect: group.maxSelect,
          options: group.options.map((o) => ({ id: o.id, name: o.name, price: o.price, isAvailable: o.isAvailable })),
        }
      : { name: "", kind: "addon", minSelect: 0, maxSelect: null, options: [{ name: "", price: "0", isAvailable: true }] },
  });
  const options = useFieldArray({ control: form.control, name: "options" });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveAddonGroupAction(slug, group?.id ?? null, values);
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{group ? `Edit ${group.name}` : "New option group"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={error} />
          <Field id="grp-name" label="Name" error={errors.name?.message} description="Guests see this, e.g. “Choose your bread” or “Extra toppings”.">
            <Input id="grp-name" autoFocus {...form.register("name")} />
          </Field>
          <Field id="grp-kind" label="Type">
            <Controller
              control={form.control}
              name="kind"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="grp-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ADDON_GROUP_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {ADDON_KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field id="grp-min" label="Minimum to pick" error={errors.minSelect?.message} description="0 makes the group optional.">
              <Input id="grp-min" type="number" min={0} max={20} {...form.register("minSelect", { valueAsNumber: true })} />
            </Field>
            <Field id="grp-max" label="Maximum to pick" error={errors.maxSelect?.message} description="Leave empty for no limit.">
              <Input
                id="grp-max"
                type="number"
                min={1}
                max={20}
                {...form.register("maxSelect", { setValueAs: (v) => (v === "" || v === null ? null : Number(v)) })}
              />
            </Field>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Options</legend>
            {errors.options?.root?.message && <p className="text-destructive text-xs">{errors.options.root.message}</p>}
            {errors.options?.message && <p className="text-destructive text-xs">{errors.options.message}</p>}
            {options.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[1fr_7rem_auto_auto] items-start gap-2">
                <div>
                  <Input aria-label={`Option ${i + 1} name`} placeholder="Name" {...form.register(`options.${i}.name`)} />
                  {errors.options?.[i]?.name && <p className="text-destructive mt-1 text-xs">{errors.options[i]?.name?.message}</p>}
                </div>
                <div>
                  <Input aria-label={`Option ${i + 1} extra price`} inputMode="decimal" placeholder="0" {...form.register(`options.${i}.price`)} />
                  {errors.options?.[i]?.price && <p className="text-destructive mt-1 text-xs">{errors.options[i]?.price?.message}</p>}
                </div>
                <Controller
                  control={form.control}
                  name={`options.${i}.isAvailable`}
                  render={({ field }) => (
                    <Switch className="mt-2" checked={field.value} onCheckedChange={field.onChange} aria-label={`Option ${i + 1} available`} />
                  )}
                />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${i + 1}`} disabled={options.fields.length === 1} onClick={() => options.remove(i)}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <p className="text-muted-foreground text-xs">Price is added to the item price; use 0 for free choices. The switch marks an option as available.</p>
            <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={options.fields.length >= 30} onClick={() => options.append({ name: "", price: "0", isAvailable: true })}>
              <Plus /> Add option
            </Button>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {group ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddonGroupsManager({ slug, currency, groups, canManage }: { slug: string; currency: string; groups: AddonGroupRow[]; canManage: boolean }) {
  const [editing, setEditing] = useState<AddonGroupRow | "new" | null>(null);
  const [pending, startTransition] = useTransition();

  const remove = (g: AddonGroupRow) =>
    startTransition(async () => {
      const r = await deleteAddonGroupAction(slug, g.id);
      if (r.ok) toast.success(r.message ?? "Deleted.");
      else toast.error(r.error);
    });

  return (
    <div className="grid gap-4">
      {canManage && (
        <Button className="justify-self-start" onClick={() => setEditing("new")}>
          <Plus /> New option group
        </Button>
      )}
      {groups.length === 0 ? (
        <EmptyState title="No option groups yet" description="Create groups like sizes of bread, extra toppings or “no onion” and attach them to menu items." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <li key={g.id} className="grid gap-3 rounded-lg border p-4">
              <div className="flex items-start gap-2">
                <div className="flex-1">
                  <p className="font-medium">{g.name}</p>
                  <p className="text-muted-foreground text-xs">
                    {ADDON_KIND_LABEL[g.kind]} · {selectionRule(g)} · used by {g.itemCount} {g.itemCount === 1 ? "item" : "items"}
                  </p>
                </div>
                {canManage && (
                  <>
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${g.name}`} onClick={() => setEditing(g)}>
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${g.name}`} disabled={pending || g.itemCount > 0} title={g.itemCount > 0 ? "Remove it from its items first" : undefined} onClick={() => remove(g)}>
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
              <ul className="flex flex-wrap gap-1.5">
                {g.options.map((o) => (
                  <li key={o.id}>
                    <Badge variant={o.isAvailable ? "secondary" : "outline"} className={o.isAvailable ? undefined : "line-through"}>
                      {o.name}
                      {o.priceMinor > 0 && ` +${formatMoney(o.priceMinor, currency)}`}
                    </Badge>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {editing && <GroupDialog slug={slug} group={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
