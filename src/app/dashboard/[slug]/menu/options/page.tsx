import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { AddonGroupsManager } from "@/features/menu/components/addon-groups-manager";
import { requirePermission } from "@/lib/auth/session";
import { minorToInput } from "@/lib/money";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Option groups" };

export default async function OptionGroupsPage({ params }: PageProps<"/dashboard/[slug]/menu/options">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "menu.view");
  const rid = ctx.restaurant.id;
  const currency = ctx.restaurant.currency;
  const supabase = await getSupabaseServerClient();
  const [groups, addons, links] = await Promise.all([
    supabase.from("addon_groups").select("*").eq("restaurant_id", rid).order("sort_order").order("name"),
    supabase.from("addons").select("id, group_id, name, price_minor, is_available").eq("restaurant_id", rid).order("sort_order"),
    supabase.from("menu_item_addon_groups").select("group_id").eq("restaurant_id", rid),
  ]);

  const rows = (groups.data ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    minSelect: g.min_select,
    maxSelect: g.max_select,
    itemCount: (links.data ?? []).filter((l) => l.group_id === g.id).length,
    options: (addons.data ?? [])
      .filter((a) => a.group_id === g.id)
      .map((a) => ({
        id: a.id,
        name: a.name,
        price: minorToInput(Number(a.price_minor), currency),
        priceMinor: Number(a.price_minor),
        isAvailable: a.is_available,
      })),
  }));

  return (
    <>
      <PageHeader
        title="Option groups"
        description="Variants like bread choices, extras and removals that guests pick when ordering. Attach them to items in the item editor."
        actions={
          <Button asChild variant="outline">
            <Link href={`/dashboard/${ctx.restaurant.slug}/menu`}>
              <ArrowLeft /> Menu
            </Link>
          </Button>
        }
      />
      <AddonGroupsManager slug={ctx.restaurant.slug} currency={currency} groups={rows} canManage={ctx.can("menu.manage")} />
    </>
  );
}
