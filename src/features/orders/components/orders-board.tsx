"use client";

import { GuestPaymentBadge } from "./guest-payment-badge";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Loader2, Utensils, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import { orderAction } from "../actions";
import { CHANNEL_LABEL, ChannelBadge, externalStateNote, isDeliveryChannel } from "@/features/delivery/components/channel-badge";
import type { LiveOrder } from "../data";
import { LiveIndicator } from "./live-indicator";
import { minutesSince, useLiveRefresh, useNow } from "../use-live-refresh";
import { tableTitle } from "@/lib/table-label";

export const ORDER_STATUS_LABEL: Record<string, string> = {
  placed: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  partially_ready: "Partly ready",
  ready: "Ready",
  served: "Served",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
const ITEM_STATUS_LABEL: Record<string, string> = {
  pending: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

const COLUMNS = [
  { key: "new", title: "New", statuses: ["placed"] },
  { key: "kitchen", title: "In the kitchen", statuses: ["accepted", "preparing", "partially_ready"] },
  { key: "ready", title: "Ready to serve", statuses: ["ready"] },
  { key: "done", title: "Done today", statuses: ["served", "completed", "rejected", "cancelled"] },
] as const;

export type BoardPermissions = { manage: boolean; kitchen: boolean; serve: boolean };

function ReasonDialog({ title, onSubmit, onClose }: { title: string; onSubmit: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>The guest sees this reason on their phone.</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={3} placeholder="e.g. Kitchen is out of paneer" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button variant="destructive" disabled={!reason.trim()} onClick={() => onSubmit(reason)}>
            {title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OrderCard({
  slug,
  order,
  currency,
  delayMinutes,
  can,
  compact = false,
}: {
  slug: string;
  order: LiveOrder;
  currency: string;
  delayMinutes: number;
  can: BoardPermissions;
  compact?: boolean;
}) {
  const now = useNow();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState<"reject" | "cancel" | null>(null);
  const age = minutesSince(order.placedAt, now);
  const late = age !== null && ["placed", "accepted", "preparing", "partially_ready"].includes(order.status) && age >= delayMinutes;
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
      } else toast.error(r.error);
    });

  return (
    <article className={cn("bg-card grid gap-2 rounded-lg border p-3 text-sm", late && "border-destructive")} aria-busy={pending}>
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">
            #{order.number} · {order.tableLabel ? tableTitle(order.tableLabel) : isDeliveryChannel(order.source) ? "Delivery" : "Takeaway"}
          </p>
          {isDeliveryChannel(order.source) && <ChannelBadge channel={order.source} orderId={order.delivery?.channelOrderId} className="mt-1" />}
          <p className="text-muted-foreground text-xs">
            {order.source === "qr" ? "QR" : order.source === "waiter" ? "Waiter" : isDeliveryChannel(order.source) ? CHANNEL_LABEL[order.source] : "POS"} ·{" "}
            {age === null ? "" : age === 0 ? "just now" : `${age} min ago`}
            {late && <span className="text-destructive font-medium"> · delayed</span>}
          </p>
        </div>
        <Badge variant={order.status === "rejected" || order.status === "cancelled" ? "destructive" : order.status === "ready" ? "default" : "secondary"}>
          {ORDER_STATUS_LABEL[order.status]}
        </Badge>
      </header>
      {!compact && (
        <ul className="grid gap-1">
          {order.items.map((i) => (
            <li key={i.id} className={cn("flex justify-between gap-2", (i.status === "cancelled" || i.status === "rejected") && "text-muted-foreground line-through")}>
              <span>
                <strong>{i.quantity}×</strong> {i.name}
                {i.variant && ` (${i.variant})`}
                {i.options.length > 0 && <span className="text-muted-foreground"> · {i.options.join(", ")}</span>}
                {i.instructions && <span className="block text-xs italic">“{i.instructions}”</span>}
              </span>
              <span className="text-muted-foreground shrink-0 text-xs">{ITEM_STATUS_LABEL[i.status]}</span>
            </li>
          ))}
        </ul>
      )}
      <GuestPaymentBadge payment={order.guestPayment} />
      {order.delivery && (
        <p className="text-muted-foreground text-xs">
          {order.delivery.customerName && <>For {order.delivery.customerName} · </>}
          {order.delivery.platformTotalMinor !== null && <>Platform total {formatMoney(order.delivery.platformTotalMinor, currency)}</>}
          {order.delivery.paymentOption && <> · {order.delivery.paymentOption}</>}
        </p>
      )}
      {externalStateNote(order.delivery?.externalState) && (
        <p className="rounded bg-amber-50 p-2 text-xs text-amber-950">{externalStateNote(order.delivery?.externalState)}</p>
      )}
      {order.notes && <p className="rounded bg-amber-50 p-2 text-xs text-amber-950">Note: {order.notes}</p>}
      {order.rejectionReason && <p className="text-muted-foreground text-xs">Reason: {order.rejectionReason}</p>}
      <footer className="flex flex-wrap items-center gap-2">
        <span className="mr-auto font-medium tabular-nums">{formatMoney(order.totalMinor, currency)}</span>
        {pending && <Loader2 className="size-4 animate-spin" />}
        {order.status === "placed" && (can.kitchen || can.manage) && (
          <>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsking("reject")}>
              <X /> Reject
            </Button>
            <Button size="sm" disabled={pending} onClick={() => run(() => orderAction(slug, order.id, "accept"))}>
              <Check /> Accept
            </Button>
          </>
        )}
        {(order.status === "ready" || order.status === "partially_ready") && can.serve && (
          <Button size="sm" disabled={pending} onClick={() => run(() => orderAction(slug, order.id, "serve"))}>
            <Utensils /> {order.status === "ready" ? "Served" : "Serve ready items"}
          </Button>
        )}
        {can.manage && ["accepted", "preparing", "partially_ready", "ready"].includes(order.status) && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking("cancel")}>
            Cancel
          </Button>
        )}
      </footer>
      {asking && (
        <ReasonDialog
          title={asking === "reject" ? "Reject order" : "Cancel order"}
          onClose={() => setAsking(null)}
          onSubmit={(reason) => {
            const action = asking;
            setAsking(null);
            run(() => orderAction(slug, order.id, action, reason));
          }}
        />
      )}
    </article>
  );
}

export function OrdersBoard({
  slug,
  branchId,
  orders,
  currency,
  delayMinutes,
  can,
}: {
  slug: string;
  branchId: string;
  orders: LiveOrder[];
  currency: string;
  delayMinutes: number;
  can: BoardPermissions;
}) {
  const live = useLiveRefresh(branchId, ["orders", "order_items"]);
  return (
    <div className="grid gap-4">
      <LiveIndicator status={live} />
      <div className="grid gap-4 lg:grid-cols-4">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => (col.statuses as readonly string[]).includes(o.status));
          const shown = col.key === "done" ? [...list].reverse().slice(0, 30) : list;
          return (
            <section key={col.key} aria-labelledby={`col-${col.key}`} className="bg-muted/40 grid content-start gap-3 rounded-lg p-3">
              <h2 id={`col-${col.key}`} className="flex items-center justify-between text-sm font-semibold">
                {col.title} <Badge variant="outline">{list.length}</Badge>
              </h2>
              {shown.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-xs">Nothing here.</p>
              ) : (
                shown.map((o) => <OrderCard key={o.id} slug={slug} order={o} currency={currency} delayMinutes={delayMinutes} can={can} compact={col.key === "done"} />)
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
