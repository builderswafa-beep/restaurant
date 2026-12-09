"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Layers, Loader2, MoreHorizontal, Plus, Printer, QrCode, Rows3, UsersRound } from "lucide-react";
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
import { TABLE_STATUS_LABEL, type TableStatus } from "../status";
import type { PlanElement, PlanTable } from "../floor-plan";
import { FloorPlan } from "./floor-plan";
import { SCENE_STATUS } from "./floor-plan-scene";

/** Small top-down table with four chairs, plates and a centrepiece, matching the floor plan. */
function TableIllustration({ color, busy }: { color: string; busy: boolean }) {
  return (
    <svg viewBox="0 0 64 56" className="h-12 w-14 shrink-0 drop-shadow-md" aria-hidden>
      <defs>
        <linearGradient id="ti-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d4a36e" />
          <stop offset="50%" stopColor="#b07b45" />
          <stop offset="100%" stopColor="#825328" />
        </linearGradient>
        <linearGradient id="ti-chair" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b4b8c0" />
          <stop offset="100%" stopColor="#7a808b" />
        </linearGradient>
      </defs>
      {[
        [16, 7, 0],
        [48, 7, 0],
        [16, 49, 180],
        [48, 49, 180],
      ].map(([x, y, r]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${r})`}>
          <rect x={-8} y={-2} width={16} height={9} rx={3} fill="url(#ti-chair)" stroke="#3f3f46" strokeWidth={0.5} />
          <rect x={-9} y={-5} width={18} height={4} rx={2} fill="#52525b" />
        </g>
      ))}
      <rect x={6} y={13} width={52} height={30} rx={4.5} fill="url(#ti-wood)" stroke="#4a2c12" strokeWidth={1.2} />
      <rect x={7.5} y={14.5} width={49} height={27} rx={3.5} fill="none" stroke="#f3d5a5" strokeOpacity={0.28} strokeWidth={0.8} />
      <path d="M9 20 H55 M9 28 H55 M9 36 H55" stroke="#4a2c12" strokeOpacity={0.22} />
      {busy && <rect x={6} y={13} width={52} height={30} rx={4.5} fill={color} fillOpacity={0.48} stroke={color} strokeWidth={1} />}
      {[
        [16, 19],
        [48, 19],
        [16, 37],
        [48, 37],
      ].map(([px, py]) => (
        <g key={`${px}-${py}`}>
          <circle cx={px} cy={py} r={3.6} fill="#fafaf9" opacity={0.92} />
          <circle cx={px} cy={py} r={2.2} fill="none" stroke="#a8a29e" strokeWidth={0.6} />
        </g>
      ))}
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <ellipse key={a} cx={32} cy={23.5} rx={2.6} ry={5} fill="#22c55e" transform={`rotate(${a} 32 28)`} />
      ))}
      <circle cx={32} cy={28} r={2.4} fill="#15803d" />
    </svg>
  );
}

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
  const tone = (SCENE_STATUS[table.isEnabled ? table.status : "disabled"] ?? SCENE_STATUS.available).color;
  const busy = table.isEnabled && table.status !== "available";
  return (
    <li
      className={cn(
        "group relative flex items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md",
        !table.isEnabled && "opacity-60",
      )}
      style={{ borderColor: `${tone}66`, boxShadow: busy ? `0 0 0 1px ${tone}33, 0 6px 18px -8px ${tone}66` : undefined }}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{table.label}</p>
        <p className="text-muted-foreground mt-0.5 flex items-center gap-1 text-xs">
          <UsersRound className="size-3.5" aria-hidden /> {table.capacity} seats
        </p>
        <span
          className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
          style={{ background: `${tone}22`, color: tone }}
        >
          <span className={cn("size-1.5 rounded-full", needsAttention && "animate-pulse-dot")} style={{ background: tone }} aria-hidden />
          {table.isEnabled ? TABLE_STATUS_LABEL[table.status] : "Disabled"}
        </span>
        {canManage && !table.hasQr && (
          <Badge variant="outline" className="mt-2 ml-1 align-middle text-[10px]">
            No QR
          </Badge>
        )}
      </div>
      <TableIllustration color={tone} busy={busy} />
      {canManage && (
        <div className="absolute top-1.5 right-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${table.label}`} disabled={pending}>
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
        </div>
      )}
    </li>
  );
}

export function TablesManager({
  slug,
  branchId,
  areas,
  tables,
  canManage,
  planTables,
  planElements,
}: {
  slug: string;
  branchId: string;
  areas: AreaRow[];
  tables: TableRow[];
  canManage: boolean;
  planTables: PlanTable[];
  planElements: PlanElement[];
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
                <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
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

      <FloorPlan
        slug={slug}
        branchId={branchId}
        canManage={canManage}
        tables={planTables}
        elements={planElements}
        areas={areas.map((a) => ({ id: a.id, name: a.name }))}
        onAddTable={() => setDialog({ kind: "table", table: null })}
        onAddArea={() => setDialog({ kind: "area", area: null })}
        onEditTable={(id) => {
          const t = tables.find((x) => x.id === id);
          if (t) setDialog({ kind: "table", table: t });
        }}
      />

      {dialog?.kind === "area" && <AreaDialog slug={slug} branchId={branchId} area={dialog.area} onClose={close} />}
      {dialog?.kind === "table" && <TableDialog slug={slug} branchId={branchId} table={dialog.table} areas={areas} onClose={close} />}
      {dialog?.kind === "bulk" && <BulkDialog slug={slug} branchId={branchId} areas={areas} onClose={close} />}
    </>
  );
}
