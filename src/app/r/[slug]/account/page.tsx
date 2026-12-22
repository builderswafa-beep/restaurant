import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { GrabStage, PageReadySignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";
import { CustomerAccountView } from "@/features/customer-account/components/customer-account-view";
import { SeasonSnowfall } from "@/features/customer-account/components/season-snowfall";
import { loadAccountPage } from "@/features/customer-account/data";
import { ConfigurationError } from "@/lib/env";
import { restaurantLogoUrl } from "@/lib/storage";

export const metadata: Metadata = {
  title: "My account",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#fdfcfa" };

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center gap-3 p-8 text-center">
      <div className="bg-card rounded-2xl border p-6 shadow-xs">
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{body}</p>
      </div>
    </main>
  );
}

async function Account({ params }: { params: PageProps<"/r/[slug]/account">["params"] }) {
  await connection();
  const { slug } = await params;
  let data;
  try {
    data = await loadAccountPage(slug);
  } catch (error) {
    if (error instanceof ConfigurationError) return <Notice title="Not available right now" body="Please try again later." />;
    throw error;
  }
  if (data.kind === "not_found") {
    return <Notice title="Restaurant not found" body="Check the link, or scan the QR code on your table again." />;
  }
  const r = data.restaurant;
  return (
    <div className="min-h-dvh" style={{ ["--brand" as string]: r.brand_primary }}>
      {/* Home-screen app: React places these in <head>. */}
      <link rel="manifest" href={`/r/${r.slug}/manifest.webmanifest`} />
      <link rel="apple-touch-icon" href={`/r/${r.slug}/app-icon?size=180`} />
      <meta name="apple-mobile-web-app-title" content={r.name} />
      <SeasonSnowfall />
      <CustomerAccountView
        restaurant={{ slug: r.slug, name: r.name, currency: r.currency, logoUrl: restaurantLogoUrl(r.logo_path), welcome: r.welcome_credit }}
        state={
          data.kind === "member"
            ? { kind: "member", account: data.account }
            : data.kind === "not_member"
              ? { kind: "not_member", signedInAs: data.signedInAs }
              : { kind: "signed_out" }
        }
      />
    </div>
  );
}

export default function AccountPage({ params }: PageProps<"/r/[slug]/account">) {
  return (
    <GrabStage openAtStart className="bg-ivory/60 dark:bg-background">
      <Suspense
        fallback={
          <main className="mx-auto grid max-w-xl gap-4 p-4" aria-busy="true" aria-label="Loading your account">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </main>
        }
      >
        <Account params={params} />
        <PageReadySignal />
      </Suspense>
    </GrabStage>
  );
}
