"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import { SUPPORTED_CURRENCIES, onboardingSchema, type OnboardingInput } from "@/lib/validation/restaurant";
import { createRestaurantAction } from "../actions";

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function OnboardingForm({ appUrl, defaultTimezone }: { appUrl: string; defaultTimezone: string }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const form = useForm<OnboardingInput>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: { name: "", slug: "", branchName: "Main branch", currency: "INR", timezone: defaultTimezone },
  });
  const { errors } = form.formState;
  const slug = useWatch({ control: form.control, name: "slug" });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await createRestaurantAction(values);
      if (result && !result.ok) {
        setFormError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field id="name" label="Restaurant name" error={errors.name?.message}>
        <Input
          id="name"
          autoFocus
          aria-invalid={!!errors.name}
          {...form.register("name", {
            onChange: (e) => {
              if (!slugTouched) form.setValue("slug", slugify(e.target.value), { shouldValidate: false });
            },
          })}
        />
      </Field>
      <Field
        id="slug"
        label="Menu URL"
        error={errors.slug?.message}
        description={
          <>
            Customers will see <span className="text-foreground font-mono">{appUrl.replace(/^https?:\/\//, "")}/menu/{slug || "your-restaurant"}</span>
          </>
        }
      >
        <Input id="slug" aria-invalid={!!errors.slug} {...form.register("slug", { onChange: () => setSlugTouched(true) })} />
      </Field>
      <Field id="branchName" label="First branch" error={errors.branchName?.message} description="You can add more branches later.">
        <Input id="branchName" aria-invalid={!!errors.branchName} {...form.register("branchName")} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="currency" label="Currency" error={errors.currency?.message}>
          <Controller
            control={form.control}
            name="currency"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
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
        <Field id="timezone" label="Time zone" error={errors.timezone?.message}>
          <Input id="timezone" aria-invalid={!!errors.timezone} {...form.register("timezone")} />
        </Field>
      </div>
      <Button type="submit" size="lg" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        Create restaurant
      </Button>
    </form>
  );
}
