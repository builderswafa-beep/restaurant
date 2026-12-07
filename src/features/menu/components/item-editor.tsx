"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Controller, useFieldArray, useForm, type Control, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import { ADDON_KIND_LABEL, DIET_LABEL, DIET_TYPES, menuItemSchema, type MenuItemInput } from "@/lib/validation/menu";
import { saveMenuItemAction } from "../item-actions";

type Option = { id: string; name: string };
export type EditorOptions = {
  categories: Option[];
  stations: Option[];
  taxRules: (Option & { isDefault: boolean })[];
  allergens: Option[];
  addonGroups: (Option & { kind: keyof typeof ADDON_KIND_LABEL; optionCount: number })[];
};

const NONE = "__none__";
const SPICE = ["Not spicy", "Mild", "Medium", "Hot"];

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 border-b pb-8 md:grid-cols-[minmax(0,13rem)_1fr]">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-muted-foreground text-xs">{description}</p>}
      </div>
      <div className="grid max-w-2xl gap-4">{children}</div>
    </section>
  );
}

function Toggle({ control, name, label, disabled }: { control: Control<MenuItemInput>; name: FieldPath<MenuItemInput>; label: string; disabled?: boolean }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
          {label}
          <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} disabled={disabled} />
        </label>
      )}
    />
  );
}

function OptionalSelect({
  id,
  value,
  onChange,
  options,
  noneLabel,
}: {
  id: string;
  value: string | null;
  onChange: (v: string | null) => void;
  options: Option[];
  noneLabel: string;
}) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{noneLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const intOrNull = (v: string) => (v === "" || v === null || v === undefined ? null : Number(v));

export function ItemEditor({
  slug,
  itemId,
  defaults,
  options,
  currency,
  canPublish,
  isPublished,
}: {
  slug: string;
  itemId: string | null;
  defaults: MenuItemInput;
  options: EditorOptions;
  currency: string;
  canPublish: boolean;
  /** Published items edited without publish rights are staged; variants and option groups are locked. */
  isPublished: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<MenuItemInput>({ resolver: zodResolver(menuItemSchema), defaultValues: defaults });
  const variants = useFieldArray({ control: form.control, name: "variants" });
  const { errors } = form.formState;
  const lockStructure = isPublished && !canPublish;
  const defaultTax = options.taxRules.find((t) => t.isDefault);

  const submit = (intent: "save" | "publish") =>
    form.handleSubmit((values) =>
      startTransition(async () => {
        setFormError(null);
        const result = await saveMenuItemAction(slug, itemId, values, intent);
        if (!result.ok) {
          setFormError(result.error);
          applyFieldErrors(form.setError, result.fieldErrors);
          return;
        }
        toast.success(result.message ?? "Saved.");
        form.reset(values);
        if (!itemId) router.replace(`/dashboard/${slug}/menu/${result.data.id}`);
      }),
    );

  return (
    <form onSubmit={submit("save")} noValidate className="grid gap-8">
      <FormError message={formError} />

      <Section title="Basics" description="What guests see first.">
        <Field id="name" label="Name" error={errors.name?.message}>
          <Input id="name" autoFocus={!itemId} aria-invalid={!!errors.name} {...form.register("name")} />
        </Field>
        <Field id="categoryId" label="Category" error={errors.categoryId?.message}>
          <Controller
            control={form.control}
            name="categoryId"
            render={({ field }) => (
              <Select value={field.value || undefined} onValueChange={field.onChange}>
                <SelectTrigger id="categoryId" className="w-full" aria-invalid={!!errors.categoryId}>
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  {options.categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </Field>
        <Field id="description" label="Description" error={errors.description?.message}>
          <Textarea id="description" rows={3} {...form.register("description")} />
        </Field>
        <Field id="ingredientsText" label="Ingredients" error={errors.ingredientsText?.message} description="Optional. Shown in the item details.">
          <Textarea id="ingredientsText" rows={2} {...form.register("ingredientsText")} />
        </Field>
      </Section>

      <Section title="Price" description={`In ${currency}. Taxes are added according to your settings.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="price" label="Price" error={errors.price?.message}>
            <Input id="price" inputMode="decimal" aria-invalid={!!errors.price} {...form.register("price")} />
          </Field>
          <Field id="compareAtPrice" label="Original price (optional)" error={errors.compareAtPrice?.message} description="Shown struck through when higher than the price.">
            <Input id="compareAtPrice" inputMode="decimal" {...form.register("compareAtPrice")} />
          </Field>
        </div>
        <Field id="taxRuleId" label="Tax" error={errors.taxRuleId?.message}>
          <Controller
            control={form.control}
            name="taxRuleId"
            render={({ field }) => (
              <OptionalSelect
                id="taxRuleId"
                value={field.value}
                onChange={field.onChange}
                options={options.taxRules}
                noneLabel={defaultTax ? `Default (${defaultTax.name})` : "No tax rule set up"}
              />
            )}
          />
        </Field>

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Sizes or variants</p>
            {!lockStructure && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => variants.append({ name: "", price: "", isDefault: variants.fields.length === 0 })}
              >
                <Plus /> Add variant
              </Button>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            {lockStructure
              ? "Variants of a published item can only be changed by someone who can publish."
              : "Optional, e.g. Half / Full. Each variant has its own full price; the item price is used when there are none."}
          </p>
          {errors.variants?.message && <p className="text-destructive text-xs">{errors.variants.message}</p>}
          {variants.fields.map((field, index) => (
            <div key={field.id} className="grid grid-cols-[1fr_8rem_auto_auto] items-start gap-2">
              <Input aria-label="Variant name" placeholder="Name" disabled={lockStructure} {...form.register(`variants.${index}.name`)} />
              <div>
                <Input
                  aria-label="Variant price"
                  inputMode="decimal"
                  placeholder="Price"
                  disabled={lockStructure}
                  aria-invalid={!!errors.variants?.[index]?.price}
                  {...form.register(`variants.${index}.price`)}
                />
                {errors.variants?.[index]?.price && <p className="text-destructive mt-1 text-xs">{errors.variants[index]?.price?.message}</p>}
              </div>
              <Controller
                control={form.control}
                name={`variants.${index}.isDefault`}
                render={({ field: f }) => (
                  <label className="flex h-8 items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={f.value}
                      disabled={lockStructure}
                      onCheckedChange={(checked) => {
                        if (checked) variants.fields.forEach((_, i) => i !== index && form.setValue(`variants.${i}.isDefault`, false, { shouldDirty: true }));
                        f.onChange(checked === true);
                      }}
                    />
                    Default
                  </label>
                )}
              />
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove variant" disabled={lockStructure} onClick={() => variants.remove(index)}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Food information" description="Dietary marks and allergens help guests choose safely.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="dietType" label="Type" error={errors.dietType?.message}>
            <Controller
              control={form.control}
              name="dietType"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="dietType" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIET_TYPES.map((d) => (
                      <SelectItem key={d} value={d}>
                        {DIET_LABEL[d]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field id="spiceLevel" label="Spice level">
            <Controller
              control={form.control}
              name="spiceLevel"
              render={({ field }) => (
                <Select value={String(field.value)} onValueChange={(v) => field.onChange(Number(v))}>
                  <SelectTrigger id="spiceLevel" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SPICE.map((label, i) => (
                      <SelectItem key={label} value={String(i)}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle control={form.control} name="isVegan" label="Vegan" />
          <Toggle control={form.control} name="isGlutenFree" label="Gluten-free" />
        </div>
        <Field id="allergens" label="Allergens" error={errors.allergenIds?.message}>
          <Controller
            control={form.control}
            name="allergenIds"
            render={({ field }) => (
              <div id="allergens" className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                {options.allergens.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={field.value.includes(a.id)}
                      onCheckedChange={(checked) => field.onChange(checked ? [...field.value, a.id] : field.value.filter((x) => x !== a.id))}
                    />
                    {a.name}
                  </label>
                ))}
              </div>
            )}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="portionLabel" label="Portion" error={errors.portionLabel?.message} description="e.g. 250 g, serves 2">
            <Input id="portionLabel" {...form.register("portionLabel")} />
          </Field>
          <Field id="caloriesKcal" label="Calories (kcal)" error={errors.caloriesKcal?.message}>
            <Input id="caloriesKcal" type="number" inputMode="numeric" min={0} {...form.register("caloriesKcal", { setValueAs: intOrNull })} />
          </Field>
          <Field id="prepTimeMinutes" label="Prep time (min)" error={errors.prepTimeMinutes?.message}>
            <Input id="prepTimeMinutes" type="number" inputMode="numeric" min={1} {...form.register("prepTimeMinutes", { setValueAs: intOrNull })} />
          </Field>
        </div>
      </Section>

      <Section title="Options" description="Extras, choices and removals guests can pick when ordering.">
        {options.addonGroups.length === 0 ? (
          <p className="text-muted-foreground text-sm">No option groups yet. Create them under Menu → Option groups.</p>
        ) : (
          <Controller
            control={form.control}
            name="addonGroupIds"
            render={({ field }) => (
              <div className="grid gap-2 rounded-md border p-3">
                {options.addonGroups.map((g) => (
                  <label key={g.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={field.value.includes(g.id)}
                      disabled={lockStructure}
                      onCheckedChange={(checked) => field.onChange(checked ? [...field.value, g.id] : field.value.filter((x) => x !== g.id))}
                    />
                    <span className="font-medium">{g.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {ADDON_KIND_LABEL[g.kind]} · {g.optionCount} option{g.optionCount === 1 ? "" : "s"}
                    </span>
                  </label>
                ))}
              </div>
            )}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="maxQuantityPerOrder" label="Max quantity per order" error={errors.maxQuantityPerOrder?.message}>
            <Input id="maxQuantityPerOrder" type="number" min={1} max={999} {...form.register("maxQuantityPerOrder", { valueAsNumber: true })} />
          </Field>
          <Field id="stationId" label="Kitchen station" error={errors.stationId?.message}>
            <Controller
              control={form.control}
              name="stationId"
              render={({ field }) => (
                <OptionalSelect id="stationId" value={field.value} onChange={field.onChange} options={options.stations} noneLabel="Default station" />
              )}
            />
          </Field>
        </div>
        <Toggle control={form.control} name="allowSpecialInstructions" label="Allow special instructions" />
      </Section>

      <Section title="Highlights" description="Badges shown on the guest menu. Use sparingly.">
        <div className="grid gap-2 sm:grid-cols-3">
          <Toggle control={form.control} name="isPopular" label="Popular" />
          <Toggle control={form.control} name="isChefRecommended" label="Chef's pick" />
          <Toggle control={form.control} name="isBestseller" label="Bestseller" />
        </div>
      </Section>

      <div className="bg-background/95 sticky bottom-0 -mx-1 flex flex-wrap justify-end gap-2 border-t px-1 py-3">
        <Button type="submit" variant={canPublish && !isPublished ? "outline" : "default"} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {isPublished ? (canPublish ? "Save" : "Save for review") : "Save draft"}
        </Button>
        {canPublish && !isPublished && (
          <Button type="button" disabled={pending} onClick={submit("publish")}>
            Save and publish
          </Button>
        )}
      </div>
    </form>
  );
}
