"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Bell, BellOff, ChefHat, Check, Expand, Loader2, RotateCcw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import { orderAction, ticketAction } from "../actions";
import type { KitchenTicket } from "../data";
import { minutesSince, useLiveRefresh, useNow } from "../use-live-refresh";
import { LiveIndicator } from "./live-indicator";

type Station = { id: string; name: string; color: string | null };
const ALL = "all";
const NONE = "none";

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
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
    });

  return (
    <article
      className={cn(
        "bg-card grid content-start gap-3.5 rounded-xl border border-t-4 p-4 shadow-elev-1 transition-all duration-200",
        ticket.status === "pending" && "border-t-primary ring-primary/20 ring-2",
        ticket.status === "accepted" && "border-t-warning",
        ticket.status === "preparing" && "border-t-info",
        ticket.status === "ready" && "border-t-success opacity-80",
        late && "border-t-destructive ring-destructive/25 ring-2",
      )}
      aria-busy={pending}
    >
      <header className="flex items-start justify-between gap-2 border-b pb-3">
        <div>
          <p className="tabular text-2xl leading-none font-bold tracking-tight">#{ticket.order.number}</p>
          <p className="text-muted-foreground mt-1 text-sm font-medium">
            {ticket.order.tableLabel ? `Table ${ticket.order.tableLabel}` : "Takeaway"}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-right">
          <span
            className={cn(
              "tabular inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-bold",
              late
                ? "bg-destructive-muted text-destructive"
                : age !== null && age >= Math.max(1, Math.floor(delayMinutes * 0.6))
                  ? "bg-warning-muted text-warning"
                  : "bg-secondary text-secondary-foreground",
            )}
          >
            {age === null ? "" : `${age} min`}
          </span>
          {station && (
            <Badge variant="outline" style={station.color ? { borderColor: station.color, color: station.color } : undefined}>
              {station.name}
            </Badge>
          )}
        </div>
      </header>
      <ul className="grid gap-2 text-base leading-snug">
        {ticket.items.map((i) => (
          <li key={i.id}>
            <span className="tabular font-bold">{i.quantity}×</span> {i.name}
            {i.variant && <span className="font-medium"> ({i.variant})</span>}
            {i.options.length > 0 && <span className="text-muted-foreground block pl-6 text-sm">{i.options.join(", ")}</span>}
            {i.instructions && <span className="text-warning block pl-6 text-sm font-medium">“{i.instructions}”</span>}
          </li>
        ))}
      </ul>
      {ticket.order.notes && (
        <p className="border-warning/30 bg-warning-muted text-warning rounded-lg border p-2.5 text-sm font-medium">
          Note: {ticket.order.notes}
        </p>
      )}
      {canUpdate && (
        <footer className="flex flex-wrap gap-2 pt-1">
          {pending && <Loader2 className="size-5 animate-spin self-center" />}
          {ticket.status === "pending" && ticket.order.status === "placed" && (
            <Button className="min-h-11" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
              <X /> Reject
            </Button>
          )}
          {ticket.status === "pending" && (
            <Button className="min-h-11" variant="outline" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "accepted"))}>
              <Check /> Accept
            </Button>
          )}
          {(ticket.status === "pending" || ticket.status === "accepted") && (
            <Button className="min-h-11 flex-1" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "preparing"))}>
              <ChefHat /> Start
            </Button>
          )}
          {ticket.status === "preparing" && (
            <Button className="min-h-11 flex-1" size="lg" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "ready"))}>
              <Check /> Ready
            </Button>
          )}
          {ticket.status === "ready" && (
            <Button variant="outline" className="min-h-11 flex-1" disabled={pending} onClick={() => run(() => ticketAction(slug, ticket.id, "preparing"))}>
              <RotateCcw /> Recall
            </Button>
          )}
        </footer>
      )}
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
  const [station, setStation] = useState(ALL);
  const [sound, setSound] = useState(false);
  const stationById = new Map(stations.map((s) => [s.id, s]));
  const visible = tickets.filter((t) => station === ALL || (station === NONE ? t.stationId === null : t.stationId === station));
  const open = visible.filter((t) => t.status !== "ready");
  const ready = visible.filter((t) => t.status === "ready");

  // Chime when new tickets arrive (only after the user turned sound on: browsers need a click first).
  const newCount = tickets.filter((t) => t.status === "pending").length;
  const lastCount = useRef(newCount);
  useEffect(() => {
    if (sound && newCount > lastCount.current) beep();
    lastCount.current = newCount;
  }, [newCount, sound]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by station">
          {[{ id: ALL, name: "All stations" }, ...stations, ...(tickets.some((t) => t.stationId === null) ? [{ id: NONE, name: "Unassigned" }] : [])].map((s) => (
            <Button key={s.id} size="sm" variant={station === s.id ? "default" : "outline"} aria-pressed={station === s.id} onClick={() => setStation(s.id)}>
              {s.name}
            </Button>
          ))}
        </div>
        <LiveIndicator status={live} className="ml-auto" />
        <Button
          size="sm"
          variant="outline"
          aria-pressed={sound}
          onClick={() => {
            if (!sound) beep();
            setSound(!sound);
          }}
        >
          {sound ? <Bell /> : <BellOff />} {sound ? "Sound on" : "Sound off"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => void document.documentElement.requestFullscreen?.()}>
          <Expand /> Full screen
        </Button>
      </div>

      {open.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-12 text-center">No open tickets. New orders appear here automatically.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {open.map((t) => (
            <TicketCard key={t.id} slug={slug} ticket={t} station={stationById.get(t.stationId ?? "")} delayMinutes={delayMinutes} canUpdate={canUpdate} />
          ))}
        </div>
      )}

      {ready.length > 0 && (
        <section aria-labelledby="ready-heading" className="grid gap-3">
          <h2 id="ready-heading" className="text-sm font-semibold">
            Ready in the last 30 minutes
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {ready.map((t) => (
              <TicketCard key={t.id} slug={slug} ticket={t} station={stationById.get(t.stationId ?? "")} delayMinutes={delayMinutes} canUpdate={canUpdate} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
