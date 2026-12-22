"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Controller, useForm, type Control, type FieldValues, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import type { ActionResult } from "@/lib/actions";
import {
  SUPPORTED_CURRENCIES,
  restaurantOperationsSchema,
  restaurantProfileSchema,
  type RestaurantOperationsInput,
  type RestaurantProfileInput,
} from "@/lib/validation/restaurant";
import { updateRestaurantOperationsAction, updateRestaurantProfileAction } from "../actions";

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 border-b pb-8 last:border-b-0 md:grid-cols-[minmax(0,14rem)_1fr]">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-muted-foreground text-xs">{description}</p>}
      </div>
      <div className="grid max-w-2xl gap-4">{children}</div>
    </section>
  );
}

function SaveBar({ pending, dirty, disabled }: { pending: boolean; dirty: boolean; disabled: boolean }) {
  return (
    <div className="flex justify-end">
      <Button type="submit" disabled={disabled || pending || !dirty}>
        {pending && <Loader2 className="animate-spin" />}
        Save changes
      </Button>
    </div>
  );
}

function ToggleRow<T extends FieldValues>({
  control,
  name,
  label,
  description,
  disabled,
}: {
  control: Control<T>;
  name: Path<T>;
  label: string;
  description: string;
  disabled: boolean;
}) {
  const id = `toggle-${name}`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="space-y-0.5">
            <label htmlFor={id} className="text-sm font-medium">
              {label}
            </label>
            <p className="text-muted-foreground text-xs">{description}</p>
          </div>
          <Switch id={id} checked={Boolean(field.value)} onCheckedChange={field.onChange} disabled={disabled} />
        </div>
      )}
    />
  );
}

function useActionForm() {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  return { pending, startTransition, formError, setFormError };
}

function handleResult<T extends FieldValues>(
  result: ActionResult,
  setFormError: (m: string | null) => void,
  setError: Parameters<typeof applyFieldErrors<T>>[0],
  onSuccess: () => void,
) {
  if (result.ok) {
    toast.success(result.message ?? "Saved.");
    onSuccess();
  } else {
    setFormError(result.error);
    applyFieldErrors(setError, result.fieldErrors);
  }
}

export function RestaurantProfileForm({
  slug,
  defaults,
  canEdit,
  timezones,
}: {
  slug: string;
  defaults: RestaurantProfileInput;
  canEdit: boolean;
  timezones: string[];
}) {
  const { pending, startTransition, formError, setFormError } = useActionForm();
  const form = useForm<RestaurantProfileInput>({ resolver: zodResolver(restaurantProfileSchema), defaultValues: defaults });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await updateRestaurantProfileAction(slug, values);
      handleResult(result, setFormError, form.setError, () => form.reset(values));
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-8">
      <FormError message={formError} />
      <fieldset disabled={!canEdit} className="grid gap-8">
        <Section title="Restaurant profile" description="Shown to guests on the QR menu, receipts and invoices.">
          <Field id="name" label="Display name" error={errors.name?.message}>
            <Input id="name" aria-invalid={!!errors.name} {...form.register("name")} />
          </Field>
          <Field id="legalName" label="Legal business name" error={errors.legalName?.message} description="Printed on tax invoices.">
            <Input id="legalName" {...form.register("legalName")} />
          </Field>
          <Field
            id="taxRegistrationId"
            label="Tax registration number"
            error={errors.taxRegistrationId?.message}
            description="For example your GSTIN. Dinezoq does not verify this number."
          >
            <Input id="taxRegistrationId" {...form.register("taxRegistrationId")} />
          </Field>
        </Section>

        <Section title="Branding" description="Colours used on the customer menu.">
          <div className="grid gap-4 sm:grid-cols-2">
            {(["brandPrimary", "brandAccent"] as const).map((name) => (
              <Field key={name} id={name} label={name === "brandPrimary" ? "Primary colour" : "Accent colour"} error={errors[name]?.message}>
                <Controller
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <div className="flex gap-2">
                      <input
                        type="color"
                        aria-label={`${name === "brandPrimary" ? "Primary" : "Accent"} colour picker`}
                        className="h-9 w-11 shrink-0 cursor-pointer rounded-md border bg-transparent p-1"
                        value={/^#[0-9a-fA-F]{6}$/.test(field.value) ? field.value : "#000000"}
                        onChange={(e) => field.onChange(e.target.value)}
                      />
                      <Input id={name} {...field} aria-invalid={!!errors[name]} className="font-mono" />
                    </div>
                  )}
                />
              </Field>
            ))}
          </div>
        </Section>

        <Section title="Regional" description="Currency and time zone apply to prices, reports and business days.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="currency" label="Currency" error={errors.currency?.message}>
              <Controller
                control={form.control}
                name="currency"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                    <SelectTrigger id="currency" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field id="defaultLocale" label="Default language code" error={errors.defaultLocale?.message} description="e.g. en, hi">
              <Input id="defaultLocale" {...form.register("defaultLocale")} />
            </Field>
          </div>
          <Field id="timezone" label="Time zone" error={errors.timezone?.message}>
            <Controller
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                  <SelectTrigger id="timezone" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {timezones.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </Section>
      </fieldset>
      {canEdit && <SaveBar pending={pending} dirty={isDirty} disabled={!canEdit} />}
    </form>
  );
}

export function RestaurantOperationsForm({
  slug,
  defaults,
  canEdit,
}: {
  slug: string;
  defaults: RestaurantOperationsInput;
  canEdit: boolean;
}) {
  const { pending, startTransition, formError, setFormError } = useActionForm();
  const form = useForm<RestaurantOperationsInput>({
    resolver: zodResolver(restaurantOperationsSchema),
    defaultValues: defaults,
  });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await updateRestaurantOperationsAction(slug, values);
      handleResult(result, setFormError, form.setError, () => form.reset(values));
    }),
  );

  const num = { valueAsNumber: true } as const;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-8">
      <FormError message={formError} />
      <fieldset disabled={!canEdit} className="grid gap-8">
        <Section title="Guest ordering" description="How QR ordering behaves at the table.">
          <Field id="welcomeMessage" label="Welcome message" error={errors.welcomeMessage?.message} description="Shown at the top of the QR menu. Up to 280 characters.">
            <Textarea id="welcomeMessage" rows={2} {...form.register("welcomeMessage")} />
          </Field>
          <ToggleRow control={form.control} name="requireTablePin" label="Require table PIN" description="Guests must enter the PIN shown by staff before ordering." disabled={!canEdit} />
          <ToggleRow control={form.control} name="requireWaiterApproval" label="Waiter approval before kitchen" description="New guest orders wait for a waiter to confirm them." disabled={!canEdit} />
          <ToggleRow control={form.control} name="allowCustomerBillRequest" label="Guests can request the bill" description="Shows a “Request bill” button on the guest menu." disabled={!canEdit} />
          <Field id="guestSessionTtlMinutes" label="Guest session length (minutes)" error={errors.guestSessionTtlMinutes?.message} description="15–1440. Guest devices must rescan after this.">
            <Input id="guestSessionTtlMinutes" type="number" inputMode="numeric" min={15} max={1440} {...form.register("guestSessionTtlMinutes", num)} />
          </Field>
        </Section>

        <Section title="UPI payments" description="Guests pay the issued bill from their UPI app, and POS shows a UPI QR code. Staff still confirm the payment arrived and record it.">
          <Field
            id="upiVpa"
            label="UPI ID (optional)"
            error={errors.upiVpa?.message}
            description="The ID payments should go to, for example yourshop@okaxis. Used only for INR restaurants."
          >
            <Input id="upiVpa" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="yourshop@okaxis" {...form.register("upiVpa")} />
          </Field>
        </Section>

        <Section title="Guest reviews" description="After a table's bill is paid, guests are asked to rate the food and service.">
          <Field
            id="googleReviewUrl"
            label="Google review link (optional)"
            error={errors.googleReviewUrl?.message}
            description="When set, guests are sent straight to Google to review you once their bill is paid (instead of the in-app rating). Find it in Google Business Profile under “Ask for reviews”."
          >
            <Input id="googleReviewUrl" type="url" inputMode="url" placeholder="https://g.page/r/…/review" {...form.register("googleReviewUrl")} />
          </Field>
        </Section>

        <Section title="Pricing and tax" description="Applied server-side to every order.">
          <ToggleRow control={form.control} name="pricesIncludeTax" label="Menu prices include tax" description="When off, tax is added on top of menu prices." disabled={!canEdit} />
          <Field id="serviceChargePercent" label="Service charge (%)" error={errors.serviceChargePercent?.message} description="0 to disable. Maximum 50%.">
            <Input id="serviceChargePercent" type="number" inputMode="decimal" step="0.01" min={0} max={50} {...form.register("serviceChargePercent", num)} />
          </Field>
        </Section>

        <Section title="Kitchen">
          <Field id="kitchenDelayMinutes" label="Delay alert after (minutes)" error={errors.kitchenDelayMinutes?.message} description="Tickets older than this are highlighted on the kitchen display.">
            <Input id="kitchenDelayMinutes" type="number" inputMode="numeric" min={1} max={240} {...form.register("kitchenDelayMinutes", num)} />
          </Field>
        </Section>

        <Section title="Numbering and receipts">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="orderNumberPrefix" label="Order number prefix" error={errors.orderNumberPrefix?.message} description="Optional, up to 6 characters.">
              <Input id="orderNumberPrefix" className="uppercase" {...form.register("orderNumberPrefix", { setValueAs: (v: string) => v.toUpperCase() })} />
            </Field>
            <Field id="invoicePrefix" label="Invoice prefix" error={errors.invoicePrefix?.message}>
              <Input id="invoicePrefix" className="uppercase" {...form.register("invoicePrefix", { setValueAs: (v: string) => v.toUpperCase() })} />
            </Field>
          </div>
          <Field id="receiptHeader" label="Receipt header" error={errors.receiptHeader?.message}>
            <Textarea id="receiptHeader" rows={2} {...form.register("receiptHeader")} />
          </Field>
          <Field id="receiptFooter" label="Receipt footer" error={errors.receiptFooter?.message}>
            <Textarea id="receiptFooter" rows={2} {...form.register("receiptFooter")} />
          </Field>
        </Section>
      </fieldset>
      {canEdit && <SaveBar pending={pending} dirty={isDirty} disabled={!canEdit} />}
    </form>
  );
}
