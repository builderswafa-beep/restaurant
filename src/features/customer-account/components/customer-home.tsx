"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Award, ChevronRight, Gift, LogOut, QrCode, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { customerSignOutAction } from "../actions";
import { formatContact } from "../contact";
import type { CustomerMembership } from "../types";
import { CustomerPasswordForm } from "./customer-password-form";
import { InstallAppPrompt } from "./install-app-prompt";
import { SeasonSnowfall } from "./season-snowfall";
import { CustomerSignIn } from "./customer-sign-in";

export type HomeMembership = CustomerMembership & { logoUrl: string | null };

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <main className="mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)] gap-4 px-4 pt-6 pb-12">
      <SeasonSnowfall />
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-xs tracking-widest uppercase">Dinezoq</p>
          <h1 className="font-display text-2xl font-bold tracking-tight">My account</h1>
        </div>
        {right}
      </header>
      <InstallAppPrompt name="My Dinezoq" />
      {children}
    </main>
  );
}

/** Signed out: log in with a mobile number or email. */
export function CustomerHomeSignIn() {
  const router = useRouter();
  return (
    <Shell>
      <section className="bg-card shadow-elev-1 grid gap-4 rounded-3xl border p-5" style={{ ["--brand" as string]: "var(--primary)" }}>
        <div>
          <h2 className="font-display text-lg font-bold">Customer login</h2>
          <p className="text-muted-foreground text-sm">See your wallet, loyalty points, offers and bills at every restaurant you&apos;ve joined.</p>
        </div>
        <CustomerSignIn slug={null} restaurantName={null} nextPath="/me" onJoined={() => router.refresh()} />
      </section>
      <p className="text-muted-foreground text-center text-xs">
        Restaurant staff? <Link href="/login" className="underline underline-offset-2">Staff sign in</Link>
      </p>
    </Shell>
  );
}

/** Signed in: every restaurant this customer has joined, with wallet, points and offers. */
export function CustomerHome({ signedInAs, memberships }: { signedInAs: string | null; memberships: HomeMembership[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const signOut = () =>
    start(async () => {
      await customerSignOutAction();
      router.refresh();
    });

  const signOutButton = (
    <Button variant="ghost" size="sm" onClick={signOut} disabled={pending} aria-label="Sign out">
      <LogOut className="size-4" />
      <span className="sr-only sm:not-sr-only">Sign out</span>
    </Button>
  );

  if (!signedInAs) {
    return (
      <Shell right={signOutButton}>
        <section className="bg-card grid gap-2 rounded-3xl border p-5">
          <h2 className="font-semibold">This is a staff login</h2>
          <p className="text-muted-foreground text-sm">Customer accounts use a mobile number or a personal email. Sign out to log in as a customer.</p>
          <Button asChild variant="outline" className="w-fit">
            <Link href="/dashboard">Go to the dashboard</Link>
          </Button>
        </section>
      </Shell>
    );
  }

  return (
    <Shell right={signOutButton}>
      <p className="text-muted-foreground -mt-2 text-sm">Signed in as {formatContact(signedInAs)}</p>
      {memberships.length === 0 ? (
        <section className="bg-card grid justify-items-center gap-3 rounded-3xl border p-8 text-center">
          <QrCode className="text-muted-foreground size-10" aria-hidden />
          <h2 className="font-semibold">No restaurants yet</h2>
          <p className="text-muted-foreground max-w-xs text-sm">
            Scan the QR code on your table at a Dinezoq restaurant and join after you pay. Your wallet, points and offers will show up here.
          </p>
        </section>
      ) : (
        <ul className="grid gap-3">
          {memberships.map((m) => (
            <li key={m.slug}>
              <Link
                href={`/r/${m.slug}/account`}
                className="bg-card shadow-elev-1 hover:border-foreground/20 flex items-center gap-3 rounded-3xl border p-4 transition-colors"
                style={{ ["--brand" as string]: m.brand_primary }}
              >
                {m.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- restaurant logos come from storage at any size
                  <img src={m.logoUrl} alt="" className="size-12 rounded-2xl border object-cover" />
                ) : (
                  <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl text-lg font-bold text-white" style={{ background: "var(--brand)" }}>
                    {m.name.slice(0, 1)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{m.name}</p>
                  <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <span className="inline-flex items-center gap-1">
                      <Wallet className="size-3.5" style={{ color: "var(--brand)" }} aria-hidden />
                      <span className="text-foreground font-medium tabular-nums">{formatMoney(m.wallet_minor, m.currency)}</span> wallet
                    </span>
                    {m.loyalty_enabled && (
                      <span className="inline-flex items-center gap-1">
                        <Award className="size-3.5" style={{ color: "var(--brand)" }} aria-hidden />
                        <span className="text-foreground font-medium tabular-nums">{m.loyalty_points.toLocaleString("en-IN")}</span> points
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Gift className="size-3.5" style={{ color: "var(--brand)" }} aria-hidden />
                      <span className="text-foreground font-medium tabular-nums">{m.offers}</span> {m.offers === 1 ? "offer" : "offers"}
                    </span>
                  </div>
                </div>
                <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {memberships.length > 0 && (
        <p className="text-muted-foreground text-center text-xs">Open a restaurant to see your bills and edit your profile there.</p>
      )}
      <section className="bg-card grid gap-2 rounded-3xl border p-5" aria-label="Password">
        <h2 className="text-sm font-semibold">Password</h2>
        <CustomerPasswordForm />
      </section>
    </Shell>
  );
}
