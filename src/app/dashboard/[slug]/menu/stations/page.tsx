import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { StationsManager } from "@/features/menu/components/stations-manager";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kitchen stations" };

export default async function StationsPage({ params }: PageProps<"/dashboard/[slug]/menu/stations">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "menu.view");
  const supabase = await getSupabaseServerClient();
  const [stations, items] = await Promise.all([
    supabase.from("kitchen_stations").select("*").eq("restaurant_id", ctx.restaurant.id).order("sort_order").order("name"),
    supabase.from("menu_items").select("station_id").eq("restaurant_id", ctx.restaurant.id).not("station_id", "is", null),
  ]);
  return (
    <>
      <PageHeader
        title="Kitchen stations"
        description="Each order is split into one ticket per station on the kitchen display. Assign a station to each item in the item editor."
        actions={
          <Button asChild variant="outline">
            <Link href={`/dashboard/${ctx.restaurant.slug}/menu`}>
              <ArrowLeft /> Menu
            </Link>
          </Button>
        }
      />
      <StationsManager
        slug={ctx.restaurant.slug}
        canManage={ctx.can("menu.manage")}
        branches={ctx.branches.map((b) => ({ id: b.id, name: b.name }))}
        stations={(stations.data ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          branchId: s.branch_id,
          isActive: s.is_active,
          itemCount: (items.data ?? []).filter((i) => i.station_id === s.id).length,
        }))}
      />
    </>
  );
}
