"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Megaphone, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sendCustomerOfferAction } from "../crm-actions";
import type { SentOfferRow } from "../crm-data";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/**
 * Offers for registered customers (those who signed up with their phone). They
 * appear on each member's account page. Email and WhatsApp are not connected yet.
 */
export function CustomerOffersPanel({
  slug,
  members,
  offers,
  coupons,
  canManage,
}: {
  slug: string;
  members: number;
  offers: SentOfferRow[];
  coupons: { id: string; code: string }[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [couponId, setCouponId] = useState("");
  const [until, setUntil] = useState("");
  const [pending, start] = useTransition();

  function send() {
    // The date input is a local calendar day; the offer runs to the end of it.
    const validUntil = until ? new Date(`${until}T23:59:59`).toISOString() : null;
    start(async () => {
      const res = await sendCustomerOfferAction(slug, { title, body, couponId: couponId || null, validUntil });
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      setTitle("");
      setBody("");
      setCouponId("");
      setUntil("");
      setOpen(false);
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Megaphone className="size-4" aria-hidden /> Offers to Members
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {members === 1 ? "1 customer has" : `${members} customers have`} signed up. Offers show on their account page.
            Email and WhatsApp sending isn&apos;t connected yet.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)} disabled={members === 0}>
            <Send className="mr-1.5 size-4" />
            Send Offer
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {members === 0 ? "When guests sign up after paying, you can send them offers here." : "No offers sent yet."}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {offers.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium">{o.title}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{o.body}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {o.coupon_code ? <Badge variant="outline" className="font-mono">{o.coupon_code}</Badge> : null}
                  <Badge variant="secondary">{o.recipients_count} sent</Badge>
                  <span className="text-muted-foreground">
                    {dateFmt.format(new Date(o.created_at))}
                    {o.valid_until ? ` – ${dateFmt.format(new Date(o.valid_until))}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send Offer to Members</DialogTitle>
            <DialogDescription>Goes to all {members} registered customers&apos; account pages.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="offer-title">Title</Label>
              <Input id="offer-title" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekend thali feast" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="offer-body">Message</Label>
              <Textarea id="offer-body" maxLength={600} rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="20% off all thalis this Saturday and Sunday." />
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1">
                <Label htmlFor="offer-coupon">Coupon (optional)</Label>
                <select
                  id="offer-coupon"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={couponId}
                  onChange={(e) => setCouponId(e.target.value)}
                >
                  <option value="">No coupon</option>
                  {coupons.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="offer-until">Valid until (optional)</Label>
                <Input id="offer-until" type="date" className="w-44" value={until} onChange={(e) => setUntil(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={pending || title.trim().length < 3 || !body.trim()} onClick={send}>
              Send to {members}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
