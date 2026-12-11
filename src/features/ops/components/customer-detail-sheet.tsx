"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Gift, Loader2, Minus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/money";
import {
  changeCustomerPointsAction,
  customerDetailAction,
  giveScratchRewardAction,
  updateCustomerAction,
  type CustomerDetail,
} from "../customer-detail-actions";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const fmtDate = (iso: string) => dateFmt.format(new Date(iso));

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-display mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function EditForm({ slug, detail, onSaved }: { slug: string; detail: CustomerDetail; onSaved: () => void }) {
  const c = detail.customer;
  const [pending, start] = useTransition();
  const [f, setF] = useState({
    fullName: c.full_name ?? "",
    phone: c.phone ?? "",
    email: c.email ?? "",
    birthday: c.birthday ?? "",
    city: c.city ?? "",
    tier: c.tier,
    notes: c.notes ?? "",
    marketingConsent: c.marketing_consent,
    birthdayOffers: c.birthday_offers_consent,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await updateCustomerAction(slug, c.id, f);
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.message);
          onSaved();
        });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="cd-name">Name</Label>
        <Input id="cd-name" value={f.fullName} onChange={(e) => set("fullName", e.target.value)} maxLength={120} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="cd-phone">Phone</Label>
          <Input id="cd-phone" type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+919876543210" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cd-email">Email</Label>
          <Input id="cd-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cd-dob">Date of birth</Label>
          <Input id="cd-dob" type="date" value={f.birthday} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("birthday", e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cd-city">City</Label>
          <Input id="cd-city" value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={80} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cd-tier">Tier</Label>
          <Input id="cd-tier" value={f.tier} onChange={(e) => set("tier", e.target.value)} maxLength={30} placeholder="standard, gold, VIP…" />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="cd-notes">Staff notes</Label>
        <Textarea id="cd-notes" value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={1000} rows={3} placeholder="Allergies, favourite table, preferences…" />
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Agreed to offers</span>
        <Switch checked={f.marketingConsent} onCheckedChange={(v) => set("marketingConsent", v)} />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Birthday treats</span>
        <Switch checked={f.birthdayOffers} onCheckedChange={(v) => set("birthdayOffers", v)} />
      </label>
      {c.user_id && (
        <p className="text-muted-foreground text-xs">
          This customer has an account and signs in with their own verified number or email, so changing the contact here doesn&apos;t change how they log in.
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full sm:w-fit">
        {pending && <Loader2 className="animate-spin" />}
        Save changes
      </Button>
    </form>
  );
}

function PointsPanel({ slug, detail, canManage, onSaved }: { slug: string; detail: CustomerDetail; canManage: boolean; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const n = Number.parseInt(amount, 10);

  function change(sign: 1 | -1) {
    start(async () => {
      const res = await changeCustomerPointsAction(slug, detail.customer.id, sign * n, note);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      setAmount("");
      setNote("");
      onSaved();
    });
  }

  return (
    <div className="grid gap-4">
      {canManage && (
        <div className="grid gap-3 rounded-xl border p-3">
          <p className="text-sm font-medium">Change points</p>
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <div className="grid gap-1.5">
              <Label htmlFor="cd-pts">Points</Label>
              <Input id="cd-pts" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder="100" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cd-reason">Reason</Label>
              <Input id="cd-reason" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Birthday bonus, correction…" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={pending || !(n > 0) || note.trim().length < 3} onClick={() => change(1)}>
              <Plus className="size-4" /> Add points
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || !(n > 0) || note.trim().length < 3 || n > detail.customer.loyalty_points}
              onClick={() => change(-1)}
            >
              <Minus className="size-4" /> Take away
            </Button>
          </div>
        </div>
      )}
      {detail.points.length === 0 ? (
        <p className="text-muted-foreground text-sm">No points history yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border text-sm">
          {detail.points.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate">{t.note ?? t.kind}</p>
                <p className="text-muted-foreground text-xs capitalize">
                  {t.kind} · {fmtDate(t.created_at)}
                </p>
              </div>
              <span className={t.points > 0 ? "font-semibold text-emerald-600 tabular-nums dark:text-emerald-400" : "font-semibold tabular-nums"}>
                {t.points > 0 ? `+${t.points}` : t.points}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScratchRewardBox({ slug, detail, canManage, onSaved }: { slug: string; detail: CustomerDetail; canManage: boolean; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const { scratch } = detail;
  if (!scratch.pending && scratch.scratched === 0 && scratch.given.length === 0) return null;
  return (
    <div className={scratch.pending ? "grid gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3" : "grid gap-1 rounded-xl border p-3"}>
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <Gift className="size-4 text-amber-500" aria-hidden />
        {scratch.pending ? `Reward unlocked: ${scratch.pending.title}` : `Scratch card ${scratch.cycle}: ${scratch.scratched}/5 circles`}
      </p>
      {scratch.pending && (
        <>
          <p className="text-muted-foreground text-xs">Unlocked {fmtDate(scratch.pending.unlocked_at)}. Hand it over, then mark it as given to start their next card.</p>
          {canManage && (
            <Button
              size="sm"
              className="w-full sm:w-fit"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await giveScratchRewardAction(slug, detail.customer.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success(res.message);
                  onSaved();
                })
              }
            >
              {pending && <Loader2 className="animate-spin" />}
              Mark reward as given
            </Button>
          )}
        </>
      )}
      {scratch.given.length > 0 && (
        <p className="text-muted-foreground text-xs">
          Given before: {scratch.given.map((g) => `${g.title} (${fmtDate(g.given_at)})`).join(", ")}
        </p>
      )}
    </div>
  );
}

/** Staff view of one customer: details, points, wallet and bills. */
export function CustomerDetailSheet({
  slug,
  currency,
  customerId,
  canManage,
  onOpenChange,
}: {
  slug: string;
  currency: string;
  customerId: string | null;
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loaded, setDetail] = useState<CustomerDetail | null>(null);
  const [failed, setError] = useState<{ id: string; message: string } | null>(null);
  const [, start] = useTransition();

  const load = useCallback(
    (cid: string) =>
      start(async () => {
        const res = await customerDetailAction(slug, cid);
        if (res.ok) {
          setDetail(res.data);
          setError(null);
        } else setError({ id: cid, message: res.error });
      }),
    [slug],
  );

  useEffect(() => {
    if (customerId) load(customerId);
  }, [customerId, load]);

  // Only show what was loaded for the customer that is open now.
  const detail = loaded && loaded.customer.id === customerId ? loaded : null;
  const error = failed && failed.id === customerId ? failed.message : null;

  const c = detail?.customer;
  const walletLeft = detail?.wallet.filter((w) => !w.redeemed_at && (!w.expires_at || new Date(w.expires_at) > new Date())).reduce((s, w) => s + w.amount_minor, 0) ?? 0;
  const reload = () => customerId && load(customerId);

  return (
    <Sheet open={customerId !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b p-4 pr-12">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            {c ? c.full_name ?? "Guest" : "Customer"}
            {c?.user_id && <Badge>Member</Badge>}
          </SheetTitle>
          <SheetDescription>{c ? [c.phone, c.email].filter(Boolean).join(" · ") || "No contact saved" : "Loading…"}</SheetDescription>
        </SheetHeader>

        {error ? (
          <p className="text-destructive p-4 text-sm">{error}</p>
        ) : !detail || !c ? (
          <div className="grid gap-3 p-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : (
          <div className="grid gap-4 p-4">
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Points" value={c.loyalty_points.toLocaleString("en-IN")} />
              <Stat label="Wallet" value={formatMoney(walletLeft, currency)} />
              <Stat label="Paid visits" value={String(detail.visits)} />
              <Stat label="Total spent" value={formatMoney(detail.spentMinor, currency)} />
            </div>
            <p className="text-muted-foreground text-xs">
              First seen {fmtDate(c.first_seen_at)} · Last seen {fmtDate(c.last_seen_at)}
              {c.birthday ? ` · Birthday ${fmtDate(c.birthday)}` : ""}
              {c.city ? ` · ${c.city}` : ""}
            </p>

            <ScratchRewardBox slug={slug} detail={detail} canManage={canManage} onSaved={reload} />

            <Tabs defaultValue={canManage ? "details" : "points"}>
              <TabsList className="w-full">
                {canManage && <TabsTrigger value="details">Details</TabsTrigger>}
                <TabsTrigger value="points">Points</TabsTrigger>
                <TabsTrigger value="wallet">Wallet</TabsTrigger>
                <TabsTrigger value="bills">Bills</TabsTrigger>
              </TabsList>
              {canManage && (
                <TabsContent value="details" className="pt-3">
                  <EditForm key={c.id} slug={slug} detail={detail} onSaved={reload} />
                </TabsContent>
              )}
              <TabsContent value="points" className="pt-3">
                <PointsPanel slug={slug} detail={detail} canManage={canManage} onSaved={reload} />
              </TabsContent>
              <TabsContent value="wallet" className="pt-3">
                {detail.wallet.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No wallet credit.</p>
                ) : (
                  <ul className="divide-y rounded-xl border text-sm">
                    {detail.wallet.map((w) => {
                      const expired = !w.redeemed_at && w.expires_at && new Date(w.expires_at) <= new Date();
                      return (
                        <li key={w.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div>
                            <p>Welcome credit · {formatMoney(w.amount_minor, currency)}</p>
                            <p className="text-muted-foreground text-xs">
                              {w.redeemed_at
                                ? `Used ${formatMoney(w.redeemed_amount_minor ?? 0, currency)} on ${fmtDate(w.redeemed_at)}`
                                : w.expires_at
                                  ? `${expired ? "Expired" : "Use by"} ${fmtDate(w.expires_at)}`
                                  : "No expiry"}
                              {w.min_bill_minor > 0 ? ` · bills of ${formatMoney(w.min_bill_minor, currency)}+` : ""}
                            </p>
                          </div>
                          <Badge variant={w.redeemed_at || expired ? "outline" : "default"}>{w.redeemed_at ? "Used" : expired ? "Expired" : "Ready"}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-muted-foreground mt-2 text-xs">The cashier applies wallet credit on a bill from POS.</p>
              </TabsContent>
              <TabsContent value="bills" className="pt-3">
                {detail.bills.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No bills linked to this customer.</p>
                ) : (
                  <ul className="divide-y rounded-xl border text-sm">
                    {detail.bills.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div>
                          <p>{b.invoice_number ?? "Bill"}</p>
                          <p className="text-muted-foreground text-xs capitalize">
                            {fmtDate(b.date)} · {b.status.replace("_", " ")}
                          </p>
                        </div>
                        <span className="font-semibold tabular-nums">{formatMoney(b.total_minor, currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
