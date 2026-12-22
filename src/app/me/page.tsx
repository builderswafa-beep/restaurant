import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { GrabStage, PageReadySignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";
import { CustomerHome, CustomerHomeSignIn, type HomeMembership } from "@/features/customer-account/components/customer-home";
import { signedInContact } from "@/features/customer-account/contact";
import type { CustomerMembership } from "@/features/customer-account/types";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { restaurantLogoUrl } from "@/lib/storage";

export const metadata: Metadata = {
  title: "My account",
  manifest: "/me/manifest.webmanifest",
  icons: { apple: "/me/app-icon?size=180" },
  appleWebApp: { capable: true, title: "My Dinezoq" },
  robots: { index: false, follow: false },
};

async function Home() {
  await connection();
  const supabase = await getSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return <CustomerHomeSignIn />;

  const signedInAs = signedInContact(claims.claims);
  let memberships: HomeMembership[] = [];
  if (signedInAs) {
    const { data } = await supabase.rpc("customer_memberships");
    memberships = ((data ?? []) as unknown as CustomerMembership[]).map((m) => ({ ...m, logoUrl: restaurantLogoUrl(m.logo_path) }));
  }
  return <CustomerHome signedInAs={signedInAs} memberships={memberships} />;
}

export default function MePage() {
  return (
    <GrabStage openAtStart className="bg-ivory/60 dark:bg-background">
      <Suspense
        fallback={
          <main className="mx-auto grid max-w-xl gap-4 p-4 pt-6" aria-busy="true" aria-label="Loading your account">
            <Skeleton className="h-10 w-40 rounded-xl" />
            <Skeleton className="h-24 w-full rounded-3xl" />
            <Skeleton className="h-24 w-full rounded-3xl" />
          </main>
        }
      >
        <Home />
        <PageReadySignal />
      </Suspense>
    </GrabStage>
  );
}
