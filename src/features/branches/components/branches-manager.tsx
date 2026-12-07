"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import { branchSchema, type BranchInput } from "@/lib/validation/restaurant";
import { createBranchAction, setBranchActiveAction, updateBranchAction } from "../actions";

export type BranchRow = {
  id: string;
  name: string;
  code: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  taxRegistrationId: string;
  isActive: boolean;
  canManage: boolean;
};

const EMPTY: BranchInput = {
  name: "",
  code: "",
  addressLine1: "",
  city: "",
  state: "",
  postalCode: "",
  phone: "",
  taxRegistrationId: "",
};

function BranchDialog({
  slug,
  branch,
  open,
  onOpenChange,
}: {
  slug: string;
  branch: BranchRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<BranchInput>({
    resolver: zodResolver(branchSchema),
    values: branch
      ? {
          name: branch.name,
          code: branch.code,
          addressLine1: branch.addressLine1,
          city: branch.city,
          state: branch.state,
          postalCode: branch.postalCode,
          phone: branch.phone,
          taxRegistrationId: branch.taxRegistrationId,
        }
      : EMPTY,
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = branch ? await updateBranchAction(slug, branch.id, values) : await createBranchAction(slug, values);
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        onOpenChange(false);
        form.reset(EMPTY);
      } else {
        setFormError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFormError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{branch ? `Edit ${branch.name}` : "New branch"}</DialogTitle>
          <DialogDescription>Branches have their own tables, staff, stock and reports.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field id="branch-name" label="Name" error={errors.name?.message}>
              <Input id="branch-name" autoFocus aria-invalid={!!errors.name} {...form.register("name")} />
            </Field>
            <Field id="branch-code" label="Code" error={errors.code?.message}>
              <Input
                id="branch-code"
                className="font-mono uppercase"
                aria-invalid={!!errors.code}
                {...form.register("code", { setValueAs: (v: string) => v.toUpperCase() })}
              />
            </Field>
          </div>
          <Field id="branch-address" label="Address" error={errors.addressLine1?.message}>
            <Input id="branch-address" {...form.register("addressLine1")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="branch-city" label="City" error={errors.city?.message}>
              <Input id="branch-city" {...form.register("city")} />
            </Field>
            <Field id="branch-state" label="State" error={errors.state?.message}>
              <Input id="branch-state" {...form.register("state")} />
            </Field>
            <Field id="branch-postal" label="Postal code" error={errors.postalCode?.message}>
              <Input id="branch-postal" {...form.register("postalCode")} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="branch-phone" label="Phone" error={errors.phone?.message}>
              <Input id="branch-phone" type="tel" {...form.register("phone")} />
            </Field>
            <Field id="branch-tax" label="Tax registration" error={errors.taxRegistrationId?.message} description="Branch GSTIN, if different.">
              <Input id="branch-tax" {...form.register("taxRegistrationId")} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {branch ? "Save changes" : "Create branch"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActiveSwitch({ slug, branch }: { slug: string; branch: BranchRow }) {
  const [pending, startTransition] = useTransition();
  return (
    <Switch
      checked={branch.isActive}
      disabled={!branch.canManage || pending}
      aria-label={branch.isActive ? `Deactivate ${branch.name}` : `Activate ${branch.name}`}
      onCheckedChange={(checked) =>
        startTransition(async () => {
          const result = await setBranchActiveAction(slug, branch.id, checked);
          if (result.ok) toast.success(result.message ?? "Saved.");
          else toast.error(result.error);
        })
      }
    />
  );
}

export function BranchesManager({ slug, branches, canCreate }: { slug: string; branches: BranchRow[]; canCreate: boolean }) {
  const [dialog, setDialog] = useState<{ open: boolean; branch: BranchRow | null }>({ open: false, branch: null });

  return (
    <>
      {canCreate && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => setDialog({ open: true, branch: null })}>
            <Plus /> New branch
          </Button>
        </div>
      )}
      {branches.length === 0 ? (
        <EmptyState title="No branches" description="Create your first branch to start adding tables and staff." />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead>Code</TableHead>
                <TableHead className="hidden md:table-cell">Location</TableHead>
                <TableHead className="hidden lg:table-cell">Phone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24 text-right">Active</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">{b.name}</TableCell>
                  <TableCell className="font-mono text-xs">{b.code}</TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">
                    {[b.city, b.state].filter(Boolean).join(", ") || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell">{b.phone || "—"}</TableCell>
                  <TableCell>
                    {b.isActive ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    <ActiveSwitch slug={slug} branch={b} />
                  </TableCell>
                  <TableCell>
                    {b.canManage && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${b.name}`} onClick={() => setDialog({ open: true, branch: b })}>
                        <Pencil />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <BranchDialog
        slug={slug}
        branch={dialog.branch}
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
    </>
  );
}
