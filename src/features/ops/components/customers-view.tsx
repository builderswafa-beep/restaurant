"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCustomerAction } from "../crm-actions";
import type { CustomerRow } from "../crm-data";
import { CustomerDetailSheet } from "./customer-detail-sheet";

export function CustomersView({
  slug,
  currency,
  customers,
  canManage,
}: {
  slug: string;
  currency: string;
  customers: CustomerRow[];
  canManage: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<string | null>(null);

  const filtered = customers.filter((c) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (c.full_name ?? "").toLowerCase().includes(q) ||
      (c.phone ?? "").toLowerCase().includes(q) ||
      (c.email ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input className="max-w-sm" placeholder="Search name, phone, email…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <UserPlus className="mr-1.5 size-4" />
            Add Customer
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No customers yet.</CardContent></Card>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {filtered.map((c) => (
            <button
              type="button"
              key={c.id}
              onClick={() => setSelected(c.id)}
              className="hover:bg-muted/50 flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left text-sm transition-colors first:rounded-t-xl last:rounded-b-xl"
              aria-label={`Open ${c.full_name ?? "guest"}`}
            >
              <div>
                <p className="font-medium">{c.full_name ?? "Guest"}</p>
                <p className="text-xs text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex items-center gap-2">
                {c.user_id ? <Badge>Member</Badge> : null}
                <Badge variant="secondary">{c.tier}</Badge>
                <Badge variant="outline">{c.loyalty_points} pts</Badge>
              </div>
            </button>
          ))}
        </div>
      )}

      <CustomerDetailSheet
        slug={slug}
        currency={currency}
        customerId={selected}
        canManage={canManage}
        onOpenChange={(o) => !o && setSelected(null)}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Customer</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="cust-name">Full Name</Label><Input id="cust-name" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="cust-phone">Phone (e.g. +919876543210)</Label><Input id="cust-phone" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="cust-email">Email</Label><Input id="cust-email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <label htmlFor="cust-consent" className="flex items-center gap-2 text-sm">
              <Checkbox id="cust-consent" checked={consent} onCheckedChange={(v) => setConsent(Boolean(v))} />
              Marketing consent granted
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await createCustomerAction(slug, { fullName, phone, email, marketingConsent: consent });
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setFullName(""); setPhone(""); setEmail(""); setOpen(false); }
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
