"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Award, ChevronDown, Gift, LayoutGrid, LogOut, Receipt, Ticket, UserRound, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { customerSignOutAction, setMarketingConsentAction } from "../actions";
import { formatContact } from "../contact";
import type { CustomerAccount, WelcomeCredit } from "../types";
import { CustomerPasswordForm } from "./customer-password-form";
import { InstallAppPrompt } from "./install-app-prompt";
import { CustomerProfileForm } from "./customer-profile-form";
import { CustomerSignIn } from "./customer-sign-in";
import { LoyaltyScratchCard } from "./loyalty-scratch-card";

type RestaurantInfo = { slug: string; name: string; currency: string; logoUrl: string | null; welcome: WelcomeCredit | null };
type ViewState = { kind: "signed_out" } | { kind: "not_member"; signedInAs: string | null } | { kind: "member"; account: CustomerAccount };

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const fmtDate = (iso: string) => dateFmt.format(new Date(iso));

function Header({ restaurant, subtitle, onSignOut }: { restaurant: RestaurantInfo; subtitle?: string; onSignOut?: () => void }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-6 pb-2">
      {restaurant.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- restaurant logos come from storage at any size
        <img src={restaurant.logoUrl} alt="" className="size-12 rounded-2xl border object-cover" />
      ) : (
        <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl text-lg font-bold text-white" style={{ background: "var(--brand)" }}>
          {restaurant.name.slice(0, 1)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="font-display truncate text-xl font-bold tracking-tight">{restaurant.name}</h1>
        {subtitle && <p className="text-muted-foreground truncate text-sm">{subtitle}</p>}
      </div>
      {onSignOut && (
        <Button variant="ghost" size="sm" onClick={onSignOut} aria-label="Sign out">
          <LogOut className="size-4" />
          <span className="sr-only sm:not-sr-only">Sign out</span>
        </Button>
      )}
    </header>
  );
}

function Section({ icon: Icon, title, children, className }: { icon: typeof Wallet; title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("bg-card shadow-elev-1 grid gap-3 rounded-3xl border p-5", className)} aria-label={title}>
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4" style={{ color: "var(--brand)" }} aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

function SignedOut({ restaurant, signedInAs }: { restaurant: RestaurantInfo; signedInAs: string | null }) {
  const router = useRouter();
  const credit = restaurant.welcome ? formatMoney(restaurant.welcome.amount_minor, restaurant.currency) : null;
  return (
    <main className="mx-auto grid max-w-md grid-cols-[minmax(0,1fr)] gap-4 pb-10">
      <Header restaurant={restaurant} subtitle="Your account" />
      <section className="bg-card shadow-elev-1 mx-4 grid gap-4 rounded-3xl border p-5">
        <div>
          <h2 className="font-display text-lg font-bold">Sign up or log in</h2>
          <p className="text-muted-foreground text-sm">
            See your bills, loyalty points, wallet and offers from {restaurant.name}.
            {credit ? ` New members get ${credit} after their first paid visit.` : ""}
          </p>
        </div>
        <CustomerSignIn
          slug={restaurant.slug}
          restaurantName={restaurant.name}
          signedInAs={signedInAs}
          onJoined={(r) => {
            if (r?.creditGranted && r.creditAmountMinor) toast.success(`${formatMoney(r.creditAmountMinor, restaurant.currency)} added to your wallet.`);
            router.refresh();
          }}
        />
      </section>
    </main>
  );
}

function LoyaltyCard({
  account,
  currency,
  name,
  pointsOverride,
}: {
  account: CustomerAccount;
  currency: string;
  name: string;
  pointsOverride?: number;
}) {
  const { loyalty, customer } = account;
  const points = pointsOverride ?? customer.loyalty_points;
  const worth = points * loyalty.redeem_value_minor;
  const goal = loyalty.min_redeem_points;
  const progress = goal > 0 ? Math.min(1, points / goal) : 1;
  return (
    <section
      aria-label="Loyalty card"
      className="shadow-elev-2 relative grid gap-4 overflow-hidden rounded-3xl p-5 text-white"
      style={{ background: "linear-gradient(135deg, var(--brand), color-mix(in oklch, var(--brand) 55%, black))" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs tracking-widest uppercase opacity-80">{name} loyalty card</p>
          <p className="font-display mt-1 text-4xl font-bold tabular-nums">{points.toLocaleString("en-IN")}</p>
          <p className="text-sm opacity-90">points · worth {formatMoney(worth, currency)}</p>
        </div>
        <Award className="size-8 opacity-80" aria-hidden />
      </div>
      {goal > 0 && (
        <div className="grid gap-1.5">
          <div className="h-2 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(points, goal)} aria-label="Points towards your first reward">
            <div className="h-full rounded-full bg-white" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="text-xs opacity-90">
            {points >= goal ? "You can spend your points on your next bill." : `${goal - points} more points until you can spend them.`}
          </p>
        </div>
      )}
      <p className="text-xs opacity-80">
        Earn {loyalty.points_per_100_minor} point{loyalty.points_per_100_minor === 1 ? "" : "s"} for every {formatMoney(100, currency)} you spend. Ask the cashier to use them.
      </p>
    </section>
  );
}

function Member({ restaurant, account }: { restaurant: RestaurantInfo; account: CustomerAccount }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [consent, setConsent] = useState(account.customer.marketing_consent);
  const [loyaltyPoints, setLoyaltyPoints] = useState(account.customer.loyalty_points);
  const { customer, wallet, visits, offers } = account;
  const currency = restaurant.currency;
  const available = wallet.filter((w) => w.status === "available");
  const balance = available.reduce((s, w) => s + w.amount_minor, 0);

  function signOut() {
    start(async () => {
      await customerSignOutAction();
      router.refresh();
    });
  }

  function toggleConsent(v: boolean) {
    setConsent(v);
    start(async () => {
      const res = await setMarketingConsentAction(restaurant.slug, v);
      if (!res.ok) {
        setConsent(!v);
        toast.error(res.error);
      } else toast.success(res.message);
    });
  }

  return (
    <main className="mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)] gap-4 px-4 pb-12">
      <Header
        restaurant={restaurant}
        subtitle={`${customer.full_name ? `${customer.full_name} · ` : ""}${formatContact(customer.signed_in_with === "phone" ? customer.phone : customer.email)}`}
        onSignOut={pending ? undefined : signOut}
      />
      <InstallAppPrompt name={restaurant.name} />

      <Section icon={Wallet} title="Wallet">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-display text-3xl font-bold tabular-nums">{formatMoney(balance, currency)}</p>
          <p className="text-muted-foreground text-xs">available</p>
        </div>
        {wallet.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {restaurant.welcome
              ? `Your ${formatMoney(restaurant.welcome.amount_minor, currency)} welcome credit appears here after your first paid visit.`
              : "No credit yet."}
          </p>
        ) : (
          <ul className="divide-y rounded-2xl border text-sm">
            {wallet.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div>
                  <p className="font-medium">Welcome credit · {formatMoney(w.amount_minor, currency)}</p>
                  <p className="text-muted-foreground text-xs">
                    {w.status === "used" && w.redeemed_at
                      ? `Used ${formatMoney(w.redeemed_amount_minor ?? 0, currency)} on ${fmtDate(w.redeemed_at)}`
                      : w.status === "expired" && w.expires_at
                        ? `Expired on ${fmtDate(w.expires_at)}`
                        : [
                            w.min_bill_minor > 0 ? `On bills of ${formatMoney(w.min_bill_minor, currency)}+` : null,
                            w.expires_at ? `Use by ${fmtDate(w.expires_at)}` : "No expiry",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                  </p>
                </div>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    w.status === "available" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
                  )}
                >
                  {w.status === "available" ? "Ready" : w.status === "used" ? "Used" : "Expired"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {balance > 0 && <p className="text-muted-foreground text-xs">On your next visit, tell the cashier your phone number or email and they&apos;ll take it off your bill.</p>}
      </Section>

      {account.scratch_card && (
        <LoyaltyScratchCard key={account.scratch_card.cycle} slug={restaurant.slug} initial={account.scratch_card} onPointsUpdated={setLoyaltyPoints} />
      )}

      {account.loyalty.enabled && (
        <LoyaltyCard account={account} currency={currency} name={restaurant.name} pointsOverride={loyaltyPoints} />
      )}

      <Section icon={Gift} title="Offers for you">
        {offers.length === 0 ? (
          <p className="text-muted-foreground text-sm">No offers right now. New ones from {restaurant.name} will show up here.</p>
        ) : (
          <ul className="grid gap-2">
            {offers.map((o) => (
              <li key={o.id} className="rounded-2xl border p-3">
                <p className="font-semibold">{o.title}</p>
                <p className="text-muted-foreground text-sm whitespace-pre-line">{o.body}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {o.coupon_code && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 font-mono font-semibold">
                      <Ticket className="size-3" aria-hidden /> {o.coupon_code}
                    </span>
                  )}
                  {o.valid_until && <span className="text-muted-foreground">Until {fmtDate(o.valid_until)}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={Receipt} title="Visits and bills">
        {visits.length === 0 ? (
          <p className="text-muted-foreground text-sm">Your bills will show up here.</p>
        ) : (
          <ul className="grid gap-2">
            {visits.map((v) => (
              <li key={v.id}>
                <details className="group rounded-2xl border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5">
                    <div>
                      <p className="text-sm font-medium">{fmtDate(v.date)} · {v.branch}</p>
                      <p className="text-muted-foreground text-xs">
                        {[v.invoice_number, v.points_earned ? `+${v.points_earned} points` : null, v.status === "refunded" ? "Refunded" : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <span className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                      {formatMoney(v.total_minor, currency)}
                      <ChevronDown className="text-muted-foreground size-4 transition-transform group-open:rotate-180" aria-hidden />
                    </span>
                  </summary>
                  <div className="grid gap-1 border-t px-3 py-2.5 text-sm">
                    {v.items.map((it, i) => (
                      <div key={i} className="flex justify-between gap-2">
                        <span>
                          {Number(it.quantity)} × {it.description}
                        </span>
                        <span className="tabular-nums">{formatMoney(it.total_minor, currency)}</span>
                      </div>
                    ))}
                    {v.discount_minor > 0 && (
                      <div className="text-muted-foreground flex justify-between gap-2">
                        <span>Discounts</span>
                        <span className="tabular-nums">−{formatMoney(v.discount_minor, currency)}</span>
                      </div>
                    )}
                    {v.tax_minor > 0 && (
                      <div className="text-muted-foreground flex justify-between gap-2">
                        <span>Tax</span>
                        <span className="tabular-nums">{formatMoney(v.tax_minor, currency)}</span>
                      </div>
                    )}
                    {v.service_charge_minor > 0 && (
                      <div className="text-muted-foreground flex justify-between gap-2">
                        <span>Service charge</span>
                        <span className="tabular-nums">{formatMoney(v.service_charge_minor, currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2 border-t pt-1 font-semibold">
                      <span>Total</span>
                      <span className="tabular-nums">{formatMoney(v.total_minor, currency)}</span>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={UserRound} title="My profile">
        <CustomerProfileForm slug={restaurant.slug} customer={customer} />
        <div className="border-t pt-3">
          <CustomerPasswordForm />
        </div>
      </Section>

      <Section icon={Gift} title="Preferences">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Offers from {restaurant.name}</span>
          <Switch checked={consent} onCheckedChange={toggleConsent} disabled={pending} />
        </label>
        <p className="text-muted-foreground text-xs">Member since {fmtDate(customer.member_since)}.</p>
      </Section>

      <Link href="/me" className="text-muted-foreground flex items-center justify-center gap-1.5 py-2 text-sm underline-offset-4 hover:underline">
        <LayoutGrid className="size-4" aria-hidden /> All my restaurants
      </Link>
    </main>
  );
}

/** The customer's own page at one restaurant: wallet, loyalty card, offers and bills. */
export function CustomerAccountView({ restaurant, state }: { restaurant: RestaurantInfo; state: ViewState }) {
  if (state.kind === "member") return <Member restaurant={restaurant} account={state.account} />;
  return <SignedOut restaurant={restaurant} signedInAs={state.kind === "not_member" ? state.signedInAs : null} />;
}
