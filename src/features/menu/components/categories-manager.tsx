"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import type { ActionResult } from "@/lib/actions";
import { categorySchema, type CategoryInput } from "@/lib/validation/menu";
import { deleteCategoryAction, moveCategoryAction, saveCategoryAction } from "../category-actions";

export type CategoryRow = { id: string; name: string; description: string; isActive: boolean; itemCount: number; publishedCount: number };

function CategoryDialog({ slug, category, onClose }: { slug: string; category: CategoryRow | null; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CategoryInput>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: category?.name ?? "", description: category?.description ?? "", isActive: category?.isActive ?? true },
  });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveCategoryAction(slug, category?.id ?? null, values);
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category ? `Edit ${category.name}` : "New category"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={error} />
          <Field id="cat-name" label="Name" error={errors.name?.message}>
            <Input id="cat-name" autoFocus {...form.register("name")} />
          </Field>
          <Field id="cat-desc" label="Description (optional)" error={errors.description?.message} description="Shown under the category heading on the guest menu.">
            <Textarea id="cat-desc" rows={2} {...form.register("description")} />
          </Field>
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className="flex items-center justify-between gap-4 rounded-md border p-3 text-sm">
                <span>
                  <span className="block font-medium">Visible to guests</span>
                  <span className="text-muted-foreground text-xs">Hidden categories keep their items but don&apos;t appear on the menu.</span>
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
              {category ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CategoriesManager({ slug, categories, canManage }: { slug: string; categories: CategoryRow[]; canManage: boolean }) {
  const [editing, setEditing] = useState<CategoryRow | null | "new">(null);
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
      } else toast.error(r.error);
    });

  return (
    <>
      {canManage && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => setEditing("new")}>
            <Plus /> New category
          </Button>
        </div>
      )}
      {categories.length === 0 ? (
        <EmptyState title="No categories yet" description="Categories group your menu, e.g. Starters, Mains, Desserts. Create one before adding items." />
      ) : (
        <ol className="divide-y rounded-lg border" aria-busy={pending}>
          {categories.map((c, i) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              {canManage && (
                <div className="flex flex-col">
                  <Button variant="ghost" size="icon-xs" aria-label={`Move ${c.name} up`} disabled={i === 0 || pending} onClick={() => run(() => moveCategoryAction(slug, c.id, "up"))}>
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Move ${c.name} down`}
                    disabled={i === categories.length - 1 || pending}
                    onClick={() => run(() => moveCategoryAction(slug, c.id, "down"))}
                  >
                    <ArrowDown />
                  </Button>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {c.name} {!c.isActive && <Badge variant="outline" className="ml-1">Hidden</Badge>}
                </p>
                <p className="text-muted-foreground text-xs">
                  <Link href={`/dashboard/${slug}/menu?category=${c.id}`} className="hover:text-foreground underline-offset-4 hover:underline">
                    {c.itemCount} item{c.itemCount === 1 ? "" : "s"}
                  </Link>{" "}
                  · {c.publishedCount} published
                </p>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${c.name}`} disabled={pending} onClick={() => run(() => deleteCategoryAction(slug, c.id))}>
                    <Trash2 />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {editing && <CategoryDialog slug={slug} category={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
