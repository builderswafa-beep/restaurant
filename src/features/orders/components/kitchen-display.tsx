"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlarmClock, Bell, BellOff, ChefHat, Check, Expand, Flame, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import { orderAction, ticketAction } from "../actions";
import type { KitchenTicket } from "../data";
import { minutesSince, useLiveRefresh, useNow } from "../use-live-refresh";
import { LiveIndicator } from "./live-indicator";
import { tableTitle } from "@/lib/table-label";
import { ChannelBadge, isDeliveryChannel } from "@/features/delivery/components/channel-badge";

type Station = { id: string; name: string; color: string | null };
const ALL = "all";
const NONE = "none";

const HERO_GRADIENT = "linear-gradient(135deg, var(--accent-end), color-mix(in oklch, var(--accent-end) 62%, black))";

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
    osc.onended = () => void ctx.close();
  } catch {
    /* audio unavailable */
  }
}

const STATUS_LABEL: Record<KitchenTicket["status"], string> = {
  pending: "New",
  accepted: "Accepted",
  preparing: "Cooking",
  ready: "Ready",
  served: "Served",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

function TicketCard({
  slug,
  ticket,
  station,
  delayMinutes,
  canUpdate,
}: {
  slug: string;
  ticket: KitchenTicket;
  station: Station | undefined;
  delayMinutes: number;
  canUpdate: boolean;
}) {
  const now = useNow();
  const [pending, startTransition] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const age = minutesSince(ticket.order.placedAt, now);
  const late = ticket.status !== "ready" && age !== null && age >= delayMinutes;
  const warn = !late && age !== null && age >= Math.max(1, Math.floor(delayMinutes * 0.6));
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
    });

  const band = late
    ? "bg-destructive text-white"
    : ticket.status === "pending"
      ? "text-white"
      : ticket.status === "accepted"
        ? "bg-warning-muted text-warning"
        : ticket.status === "preparing"
          ? "bg-info/12 text-info"
          : "bg-success/12 text-success";

  return (
    <article
      className={cn(
        "bg-card shadow-elev-1 ring-border/60 grid content-start overflow-hidden rounded-3xl ring-1 transition-all duration-200 hover:shadow-elev-2",
        ticket.status === "pending" && !late && "ring-primary/40 ring-2",
        late && "ring-destructive/40 ring-2",
        ticket.status === "ready" && "opacity-85",
      )}
      aria-busy={pending}
    >
      <div
        className={cn("flex items-center justify-between gap-2 px-4 py-2 text-xs font-bold tracking-wide uppercase", band)}
        style={ticket.status === "pending" && !late ? { backgroundImage: HERO_GRADIENT } : undefined}
      >
        <span className="inline-flex items-center gap-1.5">
          {late ? <AlarmClock className="size-3.5" aria-hidden /> : ticket.status === "pending" ? <Sparkles className="size-3.5" aria-hidden /> : ticket.status === "preparing" ? <Flame className="size-3.5" aria-hidden /> : null}
          {late ? "Late" : STATUS_LABEL[ticket.status]}
        </span>
        <span
          className={cn(
            "tabular rounded-full px-2 py-0.5 text-[11px]",
            late || ticket.status === "pending" ? "bg-white/20" : warn ? "bg-warning text-white" : "bg-background/70",
          )}
        >
          {age === null ? "" : `${age} min`}
        </span>
      </div>

      <div className="grid gap-3.5 p-4">
        <header className="flex items-start justify-between gap-2">
          <div>
            <p className="font-display tabular text-3xl leading-none font-bold tracking-tight">#{ticket.order.number}</p>
            <p className="text-muted-foreground mt-1.5 text-sm font-medium">
              {ticket.order.tableLabel ? tableTitle(ticket.order.tableLabel) : isDeliveryChannel(ticket.order.source) ? "Delivery" : "Takeaway"}
            </p>
            {isDeliveryChannel(ticket.order.source) && (
              <ChannelBadge channel={ticket.order.source} orderId={ticket.order.delivery?.channelOrderId} className="mt-1.5 text-xs" />
            )}
          </div>
          {station && (
            <span
              className="bg-muted inline-flex max-w-32 items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-xs font-semibold"
              style={station.color ? { color: station.color } : undefined}
            >
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
              {station.name}
            </span>
          )}
        </header>

        <ul className="grid gap-2.5 text-base leading-snug">
          {ticket.items.map((i) => (
            <li key={i.id} className="flex gap-2.5">
              <span className="bg-primary/10 text-primary tabular grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-sm font-bold">
                {i.quantity}×
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="font-semibold">{i.name}</span>
                {i.variant && <span className="text-muted-foreground font-medium"> ({i.variant})</span>}
                {i.options.length > 0 && <span className="text-muted-foreground block text-sm">{i.options.join(", ")}</span>}
                {i.instructions && <span className="text-warning block text-sm font-medium">“{i.instructions}”</span>}
              </span>
            </li>
          ))}
        </ul>

        {ticket.order.notes && (
          <p className="bg-warning-muted text-warning rounded-2xl p-3 text-sm font-medium">Note: {ticket.order.notes}</p>
        )}

        {canUpdate && (
          <footer className="flex flex-wrap gap-2 pt-1">
            {pending && <Loader2 className="size-5 animate-spin self-center" aria-label="Updating" />}
            {ticket.status === "pending" && ticket.order.status === "placed" && (
              <Button className="min-h-11 rounded-full" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
                <X /> Reject
              </Button>
            )}
            {ticket.status === "pending" && (
              <Button className="min-h-11 rounded-full" variant="outline" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "accepted"))}>
                <Check /> Accept
              </Button>
            )}
            {(ticket.status === "pending" || ticket.status === "accepted") && (
              <Button
                className="min-h-11 flex-1 rounded-full text-white shadow-sm"
                style={{ backgroundImage: HERO_GRADIENT }}
                disabled={pending}
                onClick={() => run(() => ticketAction(slug, ticket.id, "preparing"))}
              >
                <ChefHat /> Start
              </Button>
            )}
            {ticket.status === "preparing" && (
              <Button
                className="bg-success hover:bg-success/90 min-h-11 flex-1 rounded-full text-white shadow-sm"
                style={{ backgroundImage: "none" }}
                size="lg"
                disabled={pending}
                onClick={() => run(() => ticketAction(slug, ticket.id, "ready"))}
              >
                <Check /> Ready
              </Button>
            )}
            {ticket.status === "ready" && (
              <Button variant="outline" className="min-h-11 flex-1 rounded-full" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "preparing"))}>
                <RotateCcw /> Recall
              </Button>
            )}
          </footer>
        )}
      </div>

      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject order #{ticket.order.number}?</DialogTitle>
            <DialogDescription>The whole order is rejected and the guest sees the reason.</DialogDescription>
          </DialogHeader>
          <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={3} placeholder="e.g. Out of stock" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)}>
              Back
            </Button>
            <Button
              variant="destructive"
              disabled={!reason.trim()}
              onClick={() => {
                setRejecting(false);
                run(() => orderAction(slug, ticket.order.id, "reject", reason));
              }}
            >
              Reject order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}

export function KitchenDisplay({
  slug,
  branchId,
  tickets,
  stations,
  delayMinutes,
  canUpdate,
}: {
  slug: string;
  branchId: string;
  tickets: KitchenTicket[];
  stations: Station[];
  delayMinutes: number;
  canUpdate: boolean;
}) {
  const live = useLiveRefresh(branchId, ["kitchen_tickets", "order_items", "orders"], 20000);
  const now = useNow();
  const [station, setStation] = useState(ALL);
  const [sound, setSound] = useState(false);
  const stationById = new Map(stations.map((s) => [s.id, s]));
  const visible = tickets.filter((t) => station === ALL || (station === NONE ? t.stationId === null : t.stationId === station));
  const open = visible.filter((t) => t.status !== "ready");
  const ready = visible.filter((t) => t.status === "ready");

  const counts = {
    fresh: open.filter((t) => t.status === "pending").length,
    cooking: open.filter((t) => t.status === "accepted" || t.status === "preparing").length,
    late: open.filter((t) => {
      const age = minutesSince(t.order.placedAt, now);
      return age !== null && age >= delayMinutes;
    }).length,
    ready: ready.length,
  };

  // Chime when new tickets arrive (only after the user turned sound on: browsers need a click first).
  const newCount = tickets.filter((t) => t.status === "pending").length;
  const lastCount = useRef(newCount);
  useEffect(() => {
    if (sound && newCount > lastCount.current) beep();
    lastCount.current = newCount;
  }, [newCount, sound]);

  const filters = [
    { id: ALL, name: "All stations", color: null as string | null },
    ...stations,
    ...(tickets.some((t) => t.stationId === null) ? [{ id: NONE, name: "Unassigned", color: null }] : []),
  ];

  return (
    <div className="grid gap-5">
      <section
        aria-label="Kitchen summary"
        className="shadow-elev-3 relative isolate overflow-hidden rounded-[28px] p-5 text-white sm:p-6"
        style={{ backgroundImage: HERO_GRADIENT }}
      >
        <div aria-hidden="true" className="absolute -top-16 -right-10 -z-10 size-56 rounded-full bg-white/10 blur-2xl" />
        <div className="flex flex-wrap items-center gap-2">
          <LiveIndicator status={live} className="rounded-full bg-white/15 px-3 py-1 font-semibold text-white backdrop-blur" />
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={sound}
              onClick={() => {
                if (!sound) beep();
                setSound(!sound);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold text-stone-900 shadow-sm transition-transform outline-none hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-white/60"
            >
              {sound ? <Bell className="size-4 text-[var(--accent-end)]" /> : <BellOff className="size-4 text-stone-500" />}
              {sound ? "Sound on" : "Sound off"}
            </button>
            <button
              type="button"
              onClick={() => void document.documentElement.requestFullscreen?.()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-sm font-semibold backdrop-blur transition-colors outline-none hover:bg-white/25 focus-visible:ring-3 focus-visible:ring-white/60"
            >
              <Expand className="size-4" /> Full screen
            </button>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: "New", value: counts.fresh },
            { label: "Cooking", value: counts.cooking },
            { label: "Late", value: counts.late, alert: counts.late > 0 },
            { label: "Ready", value: counts.ready },
          ].map((c) => (
            <div key={c.label} className={cn("rounded-2xl px-4 py-3 backdrop-blur", c.alert ? "bg-red-500/35 ring-1 ring-white/30" : "bg-white/12")}>
              <dt className="text-xs text-white/75">{c.label}</dt>
              <dd className="font-display tabular mt-0.5 text-3xl font-semibold">{c.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {filters.length > 1 && (
        <div
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Filter by station"
        >
          {filters.map((s) => {
            const active = station === s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStation(s.id)}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "text-white shadow-elev-1" : "bg-card ring-border/70 text-foreground/80 hover:text-foreground ring-1",
                )}
                style={active ? { backgroundImage: HERO_GRADIENT } : undefined}
              >
                {s.color && <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: s.color }} />}
                {s.name}
              </button>
            );
          })}
        </div>
      )}

      {open.length === 0 ? (
        <div className="bg-card/60 border-border rounded-3xl border border-dashed px-6 py-14 text-center">
          <div className="bg-primary/10 text-primary mx-auto mb-3 grid size-14 place-items-center rounded-full">
            <ChefHat className="size-6" aria-hidden />
          </div>
          <p className="font-display text-base font-semibold">All caught up</p>
          <p className="text-muted-foreground mt-1 text-sm">No open tickets. New orders appear here automatically.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {open.map((t) => (
            <TicketCard key={t.id} slug={slug} ticket={t} station={stationById.get(t.stationId ?? "")} delayMinutes={delayMinutes} canUpdate={canUpdate} />
          ))}
        </div>
      )}

      {ready.length > 0 && (
        <section aria-labelledby="ready-heading" className="grid gap-3">
          <h2 id="ready-heading" className="font-display text-lg font-semibold">
            Ready in the last 30 minutes
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {ready.map((t) => (
              <TicketCard key={t.id} slug={slug} ticket={t} station={stationById.get(t.stationId ?? "")} delayMinutes={delayMinutes} canUpdate={canUpdate} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
