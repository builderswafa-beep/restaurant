import Link from "next/link";
import { ArrowRight, ChefHat, ClipboardList, QrCode, Receipt, ShieldCheck, Warehouse } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { AuroraBackground } from "@/components/ui/aurora-background";
import { Button } from "@/components/ui/button";
import { SpotlightCard } from "@/components/ui/spotlight-card";

const MODULES = [
  {
    icon: QrCode,
    title: "QR ordering at the table",
    body: "Guests scan, browse the live menu with 3D dish previews, and order. Prices and tax are always calculated on the server.",
  },
  {
    icon: ChefHat,
    title: "Kitchen display",
    body: "Tickets routed by station, with live timers and delay alerts so nothing waits on the pass.",
  },
  {
    icon: ClipboardList,
    title: "Waiter and service requests",
    body: "Table status, call-waiter requests, table PINs, and order approvals in one mobile-first workspace.",
  },
  {
    icon: Receipt,
    title: "Billing and POS",
    body: "Invoices, even split checks, discounts with approvals, loyalty points, and cash register shifts.",
  },
  {
    icon: Warehouse,
    title: "Inventory and purchasing",
    body: "Recipes deduct stock automatically. Suppliers, purchase orders, batch expiry, and branch transfers.",
  },
  {
    icon: ShieldCheck,
    title: "Roles and branches",
    body: "Fine-grained staff permissions, branch-level access, and an immutable audit log.",
  },
];

export default function HomePage() {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <AuroraBackground />
      <header className="glass-strong sticky top-0 z-20 border-x-0 border-t-0">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-3.5">
          <Logo />
          <nav className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/me">Customer login</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Staff sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/signup">Create account</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-6 pt-16 pb-20 sm:pt-24 sm:pb-24">
          <div className="border-primary/20 bg-primary/8 text-primary inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
            Restaurant operating system
          </div>
          <h1 className="font-display mt-5 max-w-3xl text-4xl leading-[1.08] font-bold tracking-tight sm:text-5xl lg:text-6xl">
            From the first scan at the table to the last receipt of the night.
          </h1>
          <p className="text-muted-foreground mt-6 max-w-2xl text-lg leading-relaxed">
            DineOS connects QR ordering, the kitchen display, service staff, billing, and stock in one system — built
            for a single café or a multi-branch group.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-11 rounded-xl px-6">
              <Link href="/signup">
                Set up your restaurant
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-11 rounded-xl px-6">
              <Link href="/login">Staff sign in</Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="modules" className="bg-sidebar border-t">
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
            <div className="max-w-xl">
              <h2 id="modules" className="text-primary text-xs font-semibold tracking-wider uppercase">
                What&apos;s inside
              </h2>
              <p className="font-display mt-2 text-2xl font-semibold tracking-tight">
                Every station on the same live data
              </p>
            </div>
            <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {MODULES.map(({ icon: Icon, title, body }) => (
                <li key={title}>
                  <SpotlightCard className="h-full p-6">
                    <div className="bg-primary/10 text-primary mb-3.5 grid size-10 place-items-center rounded-xl">
                      <Icon className="size-4.5" aria-hidden />
                    </div>
                    <h3 className="font-display font-semibold tracking-tight">{title}</h3>
                    <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{body}</p>
                  </SpotlightCard>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="text-muted-foreground border-t">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6 text-xs">
          <span>DineOS · Restaurant operating system</span>
          <span>Multi-tenant · Server-priced · RLS-enforced</span>
        </div>
      </footer>
    </div>
  );
}
