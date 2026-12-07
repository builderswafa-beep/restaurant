import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { ConfigRequired } from "@/components/config-required";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { PlatformConsole } from "@/features/platform/components/platform-console";
import { isPlatformAdmin, requireUser } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Platform Console" };

async function PlatformContent() {
  await connection();
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  await requireUser("/platform");
  if (!(await isPlatformAdmin())) notFound();

  const supabase = await getSupabaseServerClient();
  const [restaurantsRes, plansRes, flagsRes, announcementsRes, ticketsRes, auditRes] = await Promise.all([
    supabase.from("restaurants").select("id, name, slug, status, created_at").order("created_at", { ascending: false }).limit(200),
    supabase.from("subscription_plans").select("*").order("sort_order"),
    supabase.from("feature_flags").select("*").order("key"),
    supabase.from("platform_announcements").select("*").order("created_at", { ascending: false }).limit(50),
    supabase.from("support_tickets").select("*").order("created_at", { ascending: false }).limit(100),
    supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100),
  ]);

  const restaurants = restaurantsRes.data ?? [];
  const nameById = new Map(restaurants.map((r) => [r.id, r.name]));
  const tickets = (ticketsRes.data ?? []).map((t) => ({
    ...t,
    restaurantName: nameById.get(t.restaurant_id) ?? t.restaurant_id,
  }));

  return (
    <div className="min-h-dvh">
      <header className="bg-background/90 sticky top-0 z-20 border-b backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard">
              <ArrowLeft className="size-4" /> Back to restaurants
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <PlatformConsole
          restaurants={restaurants}
          plans={plansRes.data ?? []}
          flags={flagsRes.data ?? []}
          announcements={announcementsRes.data ?? []}
          tickets={tickets}
          auditLogs={auditRes.data ?? []}
        />
      </main>
    </div>
  );
}

export default function PlatformPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl p-6"><PageSkeleton /></div>}>
      <PlatformContent />
    </Suspense>
  );
}
