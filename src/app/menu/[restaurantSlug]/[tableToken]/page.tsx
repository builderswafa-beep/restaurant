import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { GrabStage, PageReadySignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";
import { GuestOrdering } from "@/features/guest/components/guest-ordering";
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
      className="min-h-dvh"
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
          info={{
            restaurantName: table.restaurant.name,
            restaurantSlug: table.restaurant.slug,
            logoUrl: table.restaurant.logoUrl,
            branchName: table.branch.name,
            tableLabel: table.table.label,
            welcomeMessage: table.welcomeMessage,
            kitchenClosed: table.branch.isOpenOverride === false,
          }}
          offers={offers}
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
    <GrabStage openAtStart className="bg-ivory/60 dark:bg-background">
      <Suspense fallback={<MenuSkeleton />}>
        <GuestMenu params={params} />
        <PageReadySignal />
      </Suspense>
    </GrabStage>
  );
}
