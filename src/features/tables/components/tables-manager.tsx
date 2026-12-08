"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Layers, Loader2, MoreHorizontal, Plus, Printer, QrCode, Rows3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import type { ActionResult } from "@/lib/actions";
import { cn } from "@/lib/utils";
import {
  bulkTablesSchema,
  diningAreaSchema,
  tableSchema,
  type BulkTablesInput,
  type DiningAreaInput,
  type TableInput,
} from "@/lib/validation/tables";
import {
  bulkCreateTablesAction,
  deleteDiningAreaAction,
  deleteTableAction,
  generateMissingQrCodesAction,
  regenerateQrCodeAction,
  saveDiningAreaAction,
  saveTableAction,
  setTableEnabledAction,
} from "../actions";
import { TABLE_STATUS_LABEL, TABLE_STATUS_TONE, type TableStatus } from "../status";

export type AreaRow = { id: string; name: string; floorLabel: string };
export type TableRow = {
  id: string;
  label: string;
  tableNumber: number | null;
  capacity: number;
  diningAreaId: string | null;
  status: TableStatus;
  isEnabled: boolean;
  hasQr: boolean;
};

const NO_AREA = "__none__";

type DialogState =
  | { kind: "area"; area: AreaRow | null }
  | { kind: "table"; table: TableRow | null }
  | { kind: "bulk" }
  | null;

function useRun() {
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<ActionResult>, onOk?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(result.message ?? "Done.");
        onOk?.();
      } else toast.error(result.error);
    });
  return { pending, run };
}

function AreaSelect({ value, onChange, areas, id }: { value: string | null; onChange: (v: string | null) => void; areas: AreaRow[]; id: string }) {
  return (
    <Select value={value ?? NO_AREA} onValueChange={(v) => onChange(v === NO_AREA ? null : v)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_AREA}>No area</SelectItem>
        {areas.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            {a.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FormDialog({
  title,
  description,
  open,
  onClose,
  onSubmit,
  pending,
  error,
  submitLabel,
  children,
}: {
  title: string;
  description?: string;
  open: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  pending: boolean;
  error: string | null;
  submitLabel: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={error} />
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AreaDialog({ slug, branchId, area, onClose }: { slug: string; branchId: string; area: AreaRow | null; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<DiningAreaInput>({
    resolver: zodResolver(diningAreaSchema),
    defaultValues: { name: area?.name ?? "", floorLabel: area?.floorLabel ?? "" },
  });
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveDiningAreaAction(slug, branchId, area?.id ?? null, values);
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        onClose();
      } else {
        setError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );
  const { errors } = form.formState;
  return (
    <FormDialog
      title={area ? `Edit ${area.name}` : "New dining area"}
      description="Group tables by room or floor, e.g. Terrace or First floor."
      open
      onClose={onClose}
      onSubmit={onSubmit}
      pending={pending}
      error={error}
      submitLabel={area ? "Save" : "Create area"}
    >
      <Field id="area-name" label="Name" error={errors.name?.message}>
        <Input id="area-name" autoFocus {...form.register("name")} />
      </Field>
      <Field id="area-floor" label="Floor (optional)" error={errors.floorLabel?.message}>
        <Input id="area-floor" {...form.register("floorLabel")} />
      </Field>
    </FormDialog>
  );
}

function TableDialog({
  slug,
  branchId,
  table,
  areas,
  onClose,
}: {
  slug: string;
  branchId: string;
  table: TableRow | null;
  areas: AreaRow[];
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TableInput>({
    resolver: zodResolver(tableSchema),
    defaultValues: {
      label: table?.label ?? "",
      tableNumber: table?.tableNumber ?? null,
      capacity: table?.capacity ?? 4,
      diningAreaId: table?.diningAreaId ?? null,
    },
  });
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveTableAction(slug, branchId, table?.id ?? null, values);
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        onClose();
      } else {
        setError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );
  const { errors } = form.formState;
  return (
    <FormDialog
      title={table ? `Edit ${table.label}` : "New table"}
      open
      onClose={onClose}
      onSubmit={onSubmit}
      pending={pending}
      error={error}
      submitLabel={table ? "Save" : "Create table"}
    >
      <div className="grid grid-cols-2 gap-4">
        <Field id="table-label" label="Label" error={errors.label?.message} description="Shown to guests and staff.">
          <Input id="table-label" autoFocus {...form.register("label")} />
        </Field>
        <Field id="table-number" label="Number (optional)" error={errors.tableNumber?.message}>
          <Input
            id="table-number"
            type="number"
            inputMode="numeric"
            min={1}
            {...form.register("tableNumber", { setValueAs: (v: string) => (v === "" || v === null ? null : Number(v)) })}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field id="table-capacity" label="Seats" error={errors.capacity?.message}>
          <Input id="table-capacity" type="number" inputMode="numeric" min={1} max={100} {...form.register("capacity", { valueAsNumber: true })} />
        </Field>
        <Field id="table-area" label="Area" error={errors.diningAreaId?.message}>
          <Controller
            control={form.control}
            name="diningAreaId"
            render={({ field }) => <AreaSelect id="table-area" value={field.value} onChange={field.onChange} areas={areas} />}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

function BulkDialog({ slug, branchId, areas, onClose }: { slug: string; branchId: string; areas: AreaRow[]; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<BulkTablesInput>({
    resolver: zodResolver(bulkTablesSchema),
    defaultValues: { prefix: "T", from: 1, to: 10, capacity: 4, diningAreaId: null },
  });
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await bulkCreateTablesAction(slug, branchId, values);
      if (result.ok) {
        toast.success(result.message ?? "Created.");
        onClose();
      } else {
        setError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );
  const { errors } = form.formState;
  return (
    <FormDialog
      title="Add several tables"
      description="Creates numbered tables, each with its own QR code. Labels are prefix + number, e.g. T1…T10."
      open
      onClose={onClose}
      onSubmit={onSubmit}
      pending={pending}
      error={error}
      submitLabel="Create tables"
    >
      <div className="grid grid-cols-3 gap-4">
        <Field id="bulk-prefix" label="Prefix" error={errors.prefix?.message}>
          <Input id="bulk-prefix" {...form.register("prefix")} />
        </Field>
        <Field id="bulk-from" label="From" error={errors.from?.message}>
          <Input id="bulk-from" type="number" min={1} {...form.register("from", { valueAsNumber: true })} />
        </Field>
        <Field id="bulk-to" label="To" error={errors.to?.message}>
          <Input id="bulk-to" type="number" min={1} {...form.register("to", { valueAsNumber: true })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field id="bulk-capacity" label="Seats each" error={errors.capacity?.message}>
          <Input id="bulk-capacity" type="number" min={1} max={100} {...form.register("capacity", { valueAsNumber: true })} />
        </Field>
        <Field id="bulk-area" label="Area" error={errors.diningAreaId?.message}>
          <Controller
            control={form.control}
            name="diningAreaId"
            render={({ field }) => <AreaSelect id="bulk-area" value={field.value} onChange={field.onChange} areas={areas} />}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

function TableCard({
  slug,
  branchId,
  table,
  canManage,
  onEdit,
}: {
  slug: string;
  branchId: string;
  table: TableRow;
  canManage: boolean;
  onEdit: () => void;
}) {
  const { pending, run } = useRun();
  const needsAttention = table.status === "bill_requested" || table.status === "payment_pending";
  return (
    <li
      className={cn(
        "glass card-hover flex flex-col gap-3 rounded-xl p-4",
        needsAttention && "ring-warning/45 ring-2",
        !table.isEnabled && "opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{table.label}</p>
          <p className="text-muted-foreground text-xs">{table.capacity} seats</p>
        </div>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${table.label}`} disabled={pending}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>
              {table.hasQr && (
                <DropdownMenuItem asChild>
                  <Link href={`/dashboard/${slug}/tables/print?table=${table.id}`}>Print QR card</Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => run(() => regenerateQrCodeAction(slug, branchId, table.id))}>
                {table.hasQr ? "Replace QR code" : "Generate QR code"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => run(() => setTableEnabledAction(slug, branchId, table.id, !table.isEnabled))}>
                {table.isEnabled ? "Disable" : "Enable"}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => run(() => deleteTableAction(slug, branchId, table.id))}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "size-2 rounded-full",
              TABLE_STATUS_TONE[table.status],
              needsAttention && "animate-pulse-dot",
            )}
            aria-hidden
          />
          {TABLE_STATUS_LABEL[table.status]}
        </span>
        {canManage && !table.hasQr && <Badge variant="outline">No QR</Badge>}
      </div>
    </li>
  );
}

export function TablesManager({
  slug,
  branchId,
  areas,
  tables,
  canManage,
}: {
  slug: string;
  branchId: string;
  areas: AreaRow[];
  tables: TableRow[];
  canManage: boolean;
}) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const { pending, run } = useRun();
  const close = () => setDialog(null);

  const groups: { area: AreaRow | null; tables: TableRow[] }[] = [
    ...areas.map((area) => ({ area, tables: tables.filter((t) => t.diningAreaId === area.id) })),
    { area: null, tables: tables.filter((t) => !t.diningAreaId || !areas.some((a) => a.id === t.diningAreaId)) },
  ].filter((g) => g.area || g.tables.length > 0);
  const missingQr = tables.filter((t) => !t.hasQr).length;

  return (
    <>
      {canManage && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Button onClick={() => setDialog({ kind: "table", table: null })}>
            <Plus /> Table
          </Button>
          <Button variant="outline" onClick={() => setDialog({ kind: "bulk" })}>
            <Rows3 /> Add several
          </Button>
          <Button variant="outline" onClick={() => setDialog({ kind: "area", area: null })}>
            <Layers /> Area
          </Button>
          <div className="ml-auto flex flex-wrap gap-2">
            {missingQr > 0 && (
              <Button variant="outline" disabled={pending} onClick={() => run(() => generateMissingQrCodesAction(slug, branchId))}>
                <QrCode /> Generate {missingQr} missing QR
              </Button>
            )}
            {tables.length > missingQr && (
              <Button asChild variant="outline">
                <Link href={`/dashboard/${slug}/tables/print`}>
                  <Printer /> Print QR cards
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {tables.length === 0 && areas.length === 0 ? (
        <EmptyState
          title="No tables yet"
          description={canManage ? "Add tables to generate QR codes guests can scan to see the menu." : "Tables appear here once a manager adds them."}
        />
      ) : (
        <div className="grid gap-8">
          {groups.map(({ area, tables: list }) => (
            <section key={area?.id ?? "none"} aria-label={area?.name ?? "Tables without an area"}>
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-sm font-semibold">{area ? area.name : areas.length ? "No area" : "Tables"}</h2>
                {area?.floorLabel && <span className="text-muted-foreground text-xs">{area.floorLabel}</span>}
                <span className="text-muted-foreground text-xs">· {list.length}</span>
                {area && canManage && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${area.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onClick={() => setDialog({ kind: "area", area })}>Edit area</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => run(() => deleteDiningAreaAction(slug, branchId, area.id))}>
                        Delete area
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {list.length === 0 ? (
                <p className="text-muted-foreground text-sm">No tables in this area.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {list.map((t) => (
                    <TableCard
                      key={t.id}
                      slug={slug}
                      branchId={branchId}
                      table={t}
                      canManage={canManage}
                      onEdit={() => setDialog({ kind: "table", table: t })}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {dialog?.kind === "area" && <AreaDialog slug={slug} branchId={branchId} area={dialog.area} onClose={close} />}
      {dialog?.kind === "table" && <TableDialog slug={slug} branchId={branchId} table={dialog.table} areas={areas} onClose={close} />}
      {dialog?.kind === "bulk" && <BulkDialog slug={slug} branchId={branchId} areas={areas} onClose={close} />}
    </>
  );
}
