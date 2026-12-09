"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Check,
  Loader2,
  Minus,
  Plus,
  Smartphone,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import {
  addLine,
  cartCount,
  cartEstimate,
  setQuantity,
  type CartLine,
} from "@/features/guest/cart";
import { GuestMenuView } from "@/features/guest/components/guest-menu-view";
import type { GuestMenu } from "@/features/guest/menu-data";
import {
  closeSessionAction,
  guestApprovalAction,
  openSessionAction,
  serviceRequestAction,
  staffOrderAction,
} from "../actions";
import type { LiveOrder } from "../data";
import type {
  FloorTable,
  PendingGuest,
  ServiceRequestRow,
} from "../floor-data";
import { minutesSince, useLiveRefresh, useNow } from "../use-live-refresh";
import { LiveIndicator } from "./live-indicator";
import { OrderCard, type BoardPermissions } from "./orders-board";
import { tableTitle } from "@/lib/table-label";

const TABLE_STATUS: Record<string, { label: string; className: string }> = {
  available: { label: "Free", className: "border-dashed" },
  occupied: {
    label: "Seated",
    className: "bg-sky-50 border-sky-300 dark:bg-sky-950 dark:border-sky-800",
  },
  ordering: {
    label: "New order",
    className:
      "bg-violet-50 border-violet-400 dark:bg-violet-950 dark:border-violet-700",
  },
  preparing: {
    label: "Preparing",
    className:
      "bg-amber-50 border-amber-300 dark:bg-amber-950 dark:border-amber-800",
  },
  food_ready: {
    label: "Food ready",
    className:
      "bg-green-100 border-green-500 dark:bg-green-950 dark:border-green-600",
  },
  served: { label: "Served", className: "bg-muted" },
  bill_requested: {
    label: "Bill requested",
    className:
      "bg-rose-50 border-rose-400 dark:bg-rose-950 dark:border-rose-700",
  },
  payment_pending: {
    label: "Payment pending",
    className: "bg-rose-50 border-rose-400 dark:bg-rose-950 dark:border-rose-700",
  },
  reserved: { label: "Reserved", className: "bg-muted" },
  cleaning: { label: "Cleaning", className: "bg-muted" },
  disabled: { label: "Disabled", className: "opacity-50" },
};
const REQUEST_LABEL: Record<string, string> = {
  waiter: "Call waiter",
  water: "Water",
  cutlery: "Cutlery",
  assistance: "Help",
  bill: "Bill",
};

export type WaiterPermissions = BoardPermissions & {
  sessions: boolean;
  service: boolean;
};

function useRunner() {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, after?: () => void) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.();
      } else toast.error(r.error);
    });
  return [pending, run] as const;
}

function OrderComposer({
  slug,
  table,
  menu,
  currency,
  pricesIncludeTax,
  onClose,
}: {
  slug: string;
  table: FloorTable;
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  onClose: () => void;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");
  const [pending, run] = useRunner();
  const key = useRef<{ key: string; signature: string } | null>(null);
  const send = () => {
    const signature = JSON.stringify([
      cart.map((l) => [l.key, l.quantity]),
      notes,
    ]);
    if (!key.current || key.current.signature !== signature)
      key.current = { key: crypto.randomUUID(), signature };
    const idempotencyKey = key.current.key;
    run(
      () =>
        staffOrderAction(slug, table.session!.id, {
          idempotencyKey,
          notes: notes.trim() || undefined,
          items: cart.map((l) => ({
            menuItemId: l.itemId,
            variantId: l.variantId,
            quantity: l.quantity,
            addonIds: l.addonIds,
            instructions: l.instructions,
          })),
        }),
      onClose,
    );
  };
  const totalCount = cartCount(cart);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b pr-12">
          <SheetTitle>Order for table {table.label}</SheetTitle>
          <SheetDescription>
            Prices are calculated by the server when you send the order.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <GuestMenuView
            menu={menu}
            currency={currency}
            pricesIncludeTax={pricesIncludeTax}
            onAdd={(line) => setCart((c) => addLine(c, line))}
          />
        </div>
        <div className="bg-background grid shrink-0 gap-2.5 border-t p-3.5">
          {cart.length > 0 && (
            <ul className="grid max-h-40 gap-1.5 overflow-y-auto text-sm">
              {cart.map((l) => (
                <li key={l.key} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    {l.name}
                    {l.variantName && ` · ${l.variantName}`}
                    {l.addonNames.length > 0 && (
                      <span className="text-muted-foreground">
                        {" "}
                        ({l.addonNames.join(", ")})
                      </span>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Decrease ${l.name}`}
                    onClick={() =>
                      setCart((c) => setQuantity(c, l.key, l.quantity - 1))
                    }
                  >
                    {l.quantity === 1 ? <Trash2 /> : <Minus />}
                  </Button>
                  <span className="w-5 text-center tabular-nums">
                    {l.quantity}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Increase ${l.name}`}
                    disabled={l.quantity >= l.maxQuantity}
                    onClick={() =>
                      setCart((c) => setQuantity(c, l.key, l.quantity + 1))
                    }
                  >
                    <Plus />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Note for the kitchen (optional)"
          />
          <Button
            size="lg"
            className="min-h-11"
            disabled={pending || cart.length === 0}
            onClick={send}
          >
            {pending && <Loader2 className="animate-spin" />}
            {cart.length
              ? `Send ${totalCount} ${totalCount === 1 ? "item" : "items"} · ${formatMoney(cartEstimate(cart), currency)}`
              : "Add items from the menu"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TableSheet({
  slug,
  table,
  orders,
  menu,
  currency,
  pricesIncludeTax,
  delayMinutes,
  can,
  onClose,
}: {
  slug: string;
  table: FloorTable;
  orders: LiveOrder[];
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  delayMinutes: number;
  can: WaiterPermissions;
  onClose: () => void;
}) {
  const [pending, run] = useRunner();
  const [party, setParty] = useState("");
  const [composing, setComposing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const now = useNow();
  const status = TABLE_STATUS[table.status] ?? {
    label: table.status,
    className: "",
  };
  const sessionOrders = table.session
    ? orders.filter((o) => o.sessionId === table.session!.id)
    : [];
  const total = sessionOrders
    .filter((o) => o.status !== "rejected" && o.status !== "cancelled")
    .reduce((s, o) => s + o.totalMinor, 0);
  const minutes = table.session
    ? minutesSince(table.session.openedAt, now)
    : null;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {tableTitle(table.label)} <Badge variant="outline">{status.label}</Badge>
          </SheetTitle>
          <SheetDescription>
            {table.area ? `${table.area} · ` : ""}
            {table.capacity} seats
            {table.session && minutes !== null && ` · open ${minutes} min`}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-8">
          {!table.isEnabled && (
            <p className="text-muted-foreground text-sm">
              This table is disabled.
            </p>
          )}
          {!table.session && table.isEnabled && can.sessions && (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(() =>
                  openSessionAction(
                    slug,
                    table.id,
                    party ? Number(party) : null,
                  ),
                );
              }}
            >
              <label className="grid flex-1 gap-1 text-sm">
                Guests (optional)
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={party}
                  onChange={(e) => setParty(e.target.value)}
                />
              </label>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />} Open table
              </Button>
            </form>
          )}
          {table.session && (
            <>
              <dl className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-sm">
                {table.session.pin && (
                  <>
                    <dt className="text-muted-foreground">Join PIN</dt>
                    <dd className="font-mono text-lg font-bold tracking-widest">
                      {table.session.pin}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">Phones joined</dt>
                <dd>{table.session.guestCount}</dd>
                {table.session.partySize && (
                  <>
                    <dt className="text-muted-foreground">Guests</dt>
                    <dd>{table.session.partySize}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Ordered so far</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(total, currency)}
                </dd>
              </dl>
              <div className="flex flex-wrap gap-2">
                {can.manage && (
                  <Button onClick={() => setComposing(true)}>
                    <Plus /> Take order
                  </Button>
                )}
                {can.sessions && (
                  <Button
                    variant="outline"
                    disabled={pending}
                    onClick={() => setConfirmClose(true)}
                  >
                    Close table
                  </Button>
                )}
              </div>
              {sessionOrders.length === 0 ? (
                <p className="text-muted-foreground text-sm">No orders yet.</p>
              ) : (
                sessionOrders.map((o) => (
                  <OrderCard
                    key={o.id}
                    slug={slug}
                    order={o}
                    currency={currency}
                    delayMinutes={delayMinutes}
                    can={can}
                  />
                ))
              )}
            </>
          )}
        </div>
        {composing && (
          <OrderComposer
            slug={slug}
            table={table}
            menu={menu}
            currency={currency}
            pricesIncludeTax={pricesIncludeTax}
            onClose={() => setComposing(false)}
          />
        )}
        <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Close table {table.label}?</DialogTitle>
              <DialogDescription>
                Phones at this table can no longer order and the table becomes
                free. Make sure the bill is settled first; billing arrives with
                the POS module.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmClose(false)}>
                Back
              </Button>
              <Button
                disabled={pending}
                onClick={() => {
                  setConfirmClose(false);
                  run(
                    () => closeSessionAction(slug, table.session!.id),
                    onClose,
                  );
                }}
              >
                Close table
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}

export function WaiterWorkspace({
  slug,
  branchId,
  floor,
  pendingGuests,
  serviceRequests,
  orders,
  menu,
  currency,
  pricesIncludeTax,
  delayMinutes,
  can,
}: {
  slug: string;
  branchId: string;
  floor: FloorTable[];
  pendingGuests: PendingGuest[];
  serviceRequests: ServiceRequestRow[];
  orders: LiveOrder[];
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  delayMinutes: number;
  can: WaiterPermissions;
}) {
  const live = useLiveRefresh(
    branchId,
    [
      "orders",
      "service_requests",
      "restaurant_tables",
      "table_sessions",
      "table_session_guests",
    ],
    20000,
  );
  const now = useNow();
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, run] = useRunner();
  const tableLabel = new Map(floor.map((t) => [t.id, t.label]));
  const ready = orders.filter(
    (o) => o.status === "ready" || o.status === "partially_ready",
  );
  const newOrders = orders.filter((o) => o.status === "placed");
  const table = floor.find((t) => t.id === selected) ?? null;
  const attention =
    serviceRequests.length +
    pendingGuests.length +
    ready.length +
    newOrders.length;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section
        aria-labelledby="floor-heading"
        className="grid content-start gap-3"
      >
        <div className="flex items-center justify-between">
          <h2 id="floor-heading" className="text-sm font-semibold">
            Floor
          </h2>
          <LiveIndicator status={live} />
        </div>
        {floor.length === 0 ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
            No tables in this branch yet. Add them on the Tables page.
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
            {floor.map((t) => {
              const s = TABLE_STATUS[t.status] ?? {
                label: t.status,
                className: "",
              };
              const calls = serviceRequests.filter(
                (r) => r.tableId === t.id,
              ).length;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(t.id)}
                    className={cn(
                      "grid h-24 w-full content-between rounded-lg border-2 p-3 text-left transition-shadow hover:shadow-md focus-visible:outline-2",
                      s.className,
                    )}
                  >
                    <span className="flex items-start justify-between">
                      <span className="text-lg font-bold">{t.label}</span>
                      {calls > 0 && (
                        <Badge variant="destructive">{calls}</Badge>
                      )}
                    </span>
                    <span className="text-xs font-medium">{s.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="attention-heading"
        className="grid content-start gap-3"
      >
        <h2
          id="attention-heading"
          className="flex items-center gap-2 text-sm font-semibold"
        >
          Needs attention{" "}
          <Badge variant={attention ? "default" : "outline"}>{attention}</Badge>
        </h2>
        {attention === 0 && (
          <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
            All caught up.
          </p>
        )}
        {serviceRequests.map((r) => {
          const age = minutesSince(r.createdAt, now);
          return (
            <div
              key={r.id}
              className="flex items-center gap-2 rounded-lg border p-3 text-sm"
            >
              <div className="flex-1">
                <p className="font-medium">
                  {tableTitle(tableLabel.get(r.tableId) ?? "?")} ·{" "}
                  {REQUEST_LABEL[r.type]}
                </p>
                <p className="text-muted-foreground text-xs">
                  {r.status === "acknowledged" ? "On the way" : "Waiting"}
                  {age !== null && ` · ${age} min`}
                  {r.note && ` · ${r.note}`}
                </p>
              </div>
              {can.service && r.status === "open" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(() => serviceRequestAction(slug, r.id, "acknowledged"))
                  }
                >
                  On my way
                </Button>
              )}
              {can.service && (
                <Button
                  size="icon-sm"
                  disabled={pending}
                  aria-label="Done"
                  onClick={() =>
                    run(() => serviceRequestAction(slug, r.id, "completed"))
                  }
                >
                  <Check />
                </Button>
              )}
            </div>
          );
        })}
        {pendingGuests.map((g) => (
          <div
            key={g.id}
            className="flex items-center gap-2 rounded-lg border p-3 text-sm"
          >
            <Smartphone className="text-muted-foreground size-4" />
            <div className="flex-1">
              <p className="font-medium">
                {tableTitle(tableLabel.get(g.tableId) ?? "?")} · new phone
              </p>
              <p className="text-muted-foreground text-xs">
                Approve only if a guest at this table just scanned.
              </p>
            </div>
            {(can.sessions || can.service) && (
              <>
                <Button
                  size="icon-sm"
                  variant="outline"
                  disabled={pending}
                  aria-label="Reject phone"
                  onClick={() =>
                    run(() => guestApprovalAction(slug, g.id, "rejected"))
                  }
                >
                  <X />
                </Button>
                <Button
                  size="icon-sm"
                  disabled={pending}
                  aria-label="Approve phone"
                  onClick={() =>
                    run(() => guestApprovalAction(slug, g.id, "approved"))
                  }
                >
                  <UserCheck />
                </Button>
              </>
            )}
          </div>
        ))}
        {[...newOrders, ...ready].map((o) => (
          <div key={o.id} className="grid gap-1">
            <p className="text-muted-foreground text-xs">
              {o.status === "placed" ? "New order" : "Ready to serve"}
            </p>
            <OrderCard
              slug={slug}
              order={o}
              currency={currency}
              delayMinutes={delayMinutes}
              can={can}
            />
          </div>
        ))}
      </section>

      {table && (
        <TableSheet
          slug={slug}
          table={table}
          orders={orders}
          menu={menu}
          currency={currency}
          pricesIncludeTax={pricesIncludeTax}
          delayMinutes={delayMinutes}
          can={can}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
