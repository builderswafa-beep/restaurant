"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError } from "@/components/forms/field";
import { saveStationAction, setStationActiveAction } from "../station-actions";

export type StationRow = { id: string; name: string; color: string | null; branchId: string | null; isActive: boolean; itemCount: number };
const EVERY = "__all__";

function StationDialog({ slug, station, branches, onClose }: { slug: string; station: StationRow | null; branches: { id: string; name: string }[]; onClose: () => void }) {
  const [name, setName] = useState(station?.name ?? "");
  const [color, setColor] = useState(station?.color ?? "#2563eb");
  const [branchId, setBranchId] = useState(station?.branchId ?? EVERY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const r = await saveStationAction(slug, station?.id ?? null, { name, color, branchId: branchId === EVERY ? null : branchId });
      if (r.ok) {
        toast.success(r.message ?? "Saved.");
        onClose();
      } else setError(r.error);
    });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{station ? `Edit ${station.name}` : "New kitchen station"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <FormError message={error} />
          <Field id="st-name" label="Name" description="e.g. Tandoor, Grill, Bar, Desserts">
            <Input id="st-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </Field>
          <Field id="st-color" label="Colour on the kitchen display">
            <Input id="st-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-20 p-1" />
          </Field>
          {branches.length > 1 && (
            <Field id="st-branch" label="Branch">
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger id="st-branch" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={EVERY}>Every branch</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="animate-spin" />}
              {station ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StationsManager({ slug, stations, branches, canManage }: { slug: string; stations: StationRow[]; branches: { id: string; name: string }[]; canManage: boolean }) {
  const [editing, setEditing] = useState<StationRow | "new" | null>(null);
  const [pending, startTransition] = useTransition();
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  return (
    <div className="grid max-w-3xl gap-4">
      {canManage && (
        <Button className="justify-self-start" onClick={() => setEditing("new")}>
          <Plus /> New station
        </Button>
      )}
      {stations.length === 0 ? (
        <EmptyState title="No kitchen stations yet" description="Without stations every order is one ticket. Add stations to split tickets, then pick a station for each item." />
      ) : (
        <ul className="divide-y rounded-lg border">
          {stations.map((s) => (
            <li key={s.id} className="flex items-center gap-3 p-3 text-sm">
              <span className="size-3 rounded-full border" style={{ backgroundColor: s.color ?? undefined }} aria-hidden />
              <div className="flex-1">
                <p className="font-medium">
                  {s.name} {!s.isActive && <Badge variant="outline">Hidden</Badge>}
                </p>
                <p className="text-muted-foreground text-xs">
                  {s.branchId ? branchName.get(s.branchId) : "Every branch"} · {s.itemCount} {s.itemCount === 1 ? "item" : "items"}
                </p>
              </div>
              {canManage && (
                <>
                  <Switch
                    checked={s.isActive}
                    disabled={pending}
                    aria-label={`${s.name} active`}
                    onCheckedChange={(v) =>
                      startTransition(async () => {
                        const r = await setStationActiveAction(slug, s.id, v);
                        if (r.ok) toast.success(r.message ?? "Saved.");
                        else toast.error(r.error);
                      })
                    }
                  />
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                    <Pencil />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <StationDialog slug={slug} station={editing === "new" ? null : editing} branches={branches} onClose={() => setEditing(null)} />}
    </div>
  );
}
