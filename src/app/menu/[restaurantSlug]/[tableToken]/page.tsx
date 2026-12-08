import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Skeleton } from "@/components/ui/skeleton";
import { GuestOrdering } from "@/features/guest/components/guest-ordering";
import { OfferStrip } from "@/features/guest/components/offer-strip";
import {
  loadGuestMenu,
  loadGuestOffers,
  resolveGuestTable,
} from "@/features/guest/menu-data";
import { ConfigurationError } from "@/lib/env";

export const metadata: Metadata = {
  title: "Menu",
  // QR links are per-table and must never be indexed or leak through referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fdfcfa",
};

const MESSAGES = {
  invalid: {
    title: "This QR code isn't valid",
    body: "It may have been replaced. Please ask your server for help or scan the code on your table again.",
  },
  unavailable: {
    title: "Menu not available right now",
    body: "This table isn't taking orders at the moment. Please ask your server for help.",
  },
  rate_limited: {
    title: "Too many requests",
    body: "Please wait a minute and try again.",
  },
  not_configured: {
    title: "Menu not available right now",
    body: "The restaurant's system is not set up yet. Please ask your server for the menu.",
  },
} as const;

function Notice({ kind }: { kind: keyof typeof MESSAGES }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center gap-3 p-8 text-center">
      <div className="bg-card rounded-2xl border p-6 shadow-xs">
        <h1 className="font-display text-xl font-semibold">
          {MESSAGES[kind].title}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
          {MESSAGES[kind].body}
        </p>
      </div>
    </main>
  );
}

async function GuestMenu({
  params,
}: {
  params: PageProps<"/menu/[restaurantSlug]/[tableToken]">["params"];
}) {
  await connection();
  const { restaurantSlug, tableToken } = await params;
  let resolved;
  try {
    resolved = await resolveGuestTable(restaurantSlug, tableToken);
  } catch (error) {
    if (error instanceof ConfigurationError)
      return <Notice kind="not_configured" />;
    throw error;
  }
  if (!resolved.ok) return <Notice kind={resolved.reason} />;
  const { table } = resolved;
  const [menu, offers] = await Promise.all([
    loadGuestMenu(table),
    loadGuestOffers(table.restaurant.id),
  ]);

  return (
    <div
      className="bg-ivory/60 dark:bg-background min-h-dvh"
      style={{ ["--brand" as string]: table.restaurant.brandPrimary }}
    >
      <main className="mx-auto min-h-dvh max-w-2xl">
        <GuestOrdering
          tableToken={tableToken}
          menu={menu}
          currency={table.restaurant.currency}
          pricesIncludeTax={table.pricesIncludeTax}
          canOrder={table.branch.isOpenOverride !== false}
          allowBillRequest={table.allowBillRequest}
          header={
            <>
              <OfferStrip
                offers={offers}
                currency={table.restaurant.currency}
              />
              <header className="px-4 pt-5 pb-3">
                <div
                  className="relative overflow-hidden rounded-2xl border p-5 shadow-elev-1"
                  style={{
                    background:
                      "linear-gradient(135deg, color-mix(in oklch, var(--brand) 12%, var(--card)), var(--card) 70%)",
                  }}
                >
                  <div
                    aria-hidden
                    className="absolute inset-x-0 top-0 h-1.5"
                    style={{ backgroundColor: "var(--brand)" }}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="glass inline-flex items-center rounded-full px-3 py-1 text-xs font-medium">
                      {table.branch.name}
                    </span>
                    <span
                      className="shadow-elev-1 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold text-white"
                      style={{ backgroundColor: "var(--brand)" }}
                    >
                      Table {table.table.label}
                    </span>
                  </div>
                  <h1 className="font-display mt-3.5 text-2xl font-bold tracking-tight sm:text-3xl">
                    {table.restaurant.name}
                  </h1>
                  {table.welcomeMessage && (
                    <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                      {table.welcomeMessage}
                    </p>
                  )}
                  {table.branch.isOpenOverride === false && (
                    <p className="border-warning/30 bg-warning-muted text-warning mt-3 rounded-xl border px-3 py-2.5 text-sm font-medium">
                      The kitchen is closed right now, so ordering is paused.
                      You can still browse the menu.
                    </p>
                  )}
                </div>
              </header>
            </>
          }
        />
      </main>
    </div>
  );
}

function MenuSkeleton() {
  return (
    <main
      className="mx-auto grid max-w-2xl gap-4 p-4"
      aria-busy="true"
      aria-label="Loading menu"
    >
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-28 w-full rounded-2xl" />
      ))}
    </main>
  );
}

export default function GuestMenuPage({
  params,
}: PageProps<"/menu/[restaurantSlug]/[tableToken]">) {
  return (
    <Suspense fallback={<MenuSkeleton />}>
      <GuestMenu params={params} />
    </Suspense>
  );
}
