"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createReservationAction, updateReservationStatusAction } from "../crm-actions";
import type { ReservationRow } from "../crm-data";
import { tableTitle } from "@/lib/table-label";

export function ReservationsView({
  slug,
  branchId,
  timezone,
  reservations,
  tables,
  canManage,
}: {
  slug: string;
  branchId: string;
  timezone: string;
  reservations: ReservationRow[];
  tables: { id: string; label: string; capacity: number }[];
  canManage: boolean;
}) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [startsAt, setStartsAt] = useState("");
  const [tableId, setTableId] = useState("");
  const [notes, setNotes] = useState("");

  function fmt(iso: string) {
    return new Intl.DateTimeFormat("en-IN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  }

  return (
    <div className="space-y-4">
      {canManage ? (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setOpen(true)}>
            <CalendarPlus className="mr-1.5 size-4" />
            New Reservation
          </Button>
        </div>
      ) : null}

      {reservations.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No reservations yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {reservations.map((r) => (
            <Card key={r.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-sm">
                <div>
                  <p className="font-semibold">
                    {r.guest_name} · {r.party_size} guests
                    {r.table_label ? <span className="ml-2 text-xs font-normal text-muted-foreground">{tableTitle(r.table_label)}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {fmt(r.starts_at)} {r.guest_phone ? `· ${r.guest_phone}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={r.status === "confirmed" || r.status === "seated" ? "default" : "secondary"}>
                    {r.status.replace("_", " ")}
                  </Badge>
                  {canManage && r.status === "pending" ? (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const res = await updateReservationStatusAction(slug, r.id, "confirmed"); if (!res.ok) toast.error(res.error); })}>Confirm</Button>
                  ) : null}
                  {canManage && r.status === "confirmed" ? (
                    <Button size="sm" disabled={pending} onClick={() => start(async () => { const res = await updateReservationStatusAction(slug, r.id, "seated"); if (!res.ok) toast.error(res.error); })}>Seat</Button>
                  ) : null}
                  {canManage && r.status === "seated" ? (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const res = await updateReservationStatusAction(slug, r.id, "completed"); if (!res.ok) toast.error(res.error); })}>Complete</Button>
                  ) : null}
                  {canManage && ["pending", "confirmed"].includes(r.status) ? (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const res = await updateReservationStatusAction(slug, r.id, "cancelled"); if (!res.ok) toast.error(res.error); })}>Cancel</Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Reservation</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="res-name">Guest Name</Label><Input id="res-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label htmlFor="res-phone">Phone</Label><Input id="res-phone" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="res-party">Party Size</Label><Input id="res-party" type="number" min={1} max={100} value={partySize} onChange={(e) => setPartySize(e.target.value)} /></div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="res-starts">Date &amp; Time</Label>
              <Input id="res-starts" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="res-table">Table (optional)</Label>
              <select id="res-table" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={tableId} onChange={(e) => setTableId(e.target.value)}>
                <option value="">Assign later</option>
                {tables.map((t) => <option key={t.id} value={t.id}>{t.label} (seats {t.capacity})</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label htmlFor="res-notes">Notes</Label><Input id="res-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() => {
                if (!startsAt) { toast.error("Select a date and time."); return; }
                const startIso = new Date(startsAt).toISOString();
                const endIso = new Date(new Date(startsAt).getTime() + 90 * 60 * 1000).toISOString();
                start(async () => {
                  const res = await createReservationAction(slug, branchId, {
                    guestName,
                    guestPhone,
                    partySize: Number(partySize) || 2,
                    startsAt: startIso,
                    endsAt: endIso,
                    tableId: tableId || null,
                    notes,
                  });
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setGuestName(""); setOpen(false); }
                });
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
