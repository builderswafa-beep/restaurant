import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { loadBranchMenu } from "@/features/guest/menu-data";
import { WaiterWorkspace } from "@/features/orders/components/waiter-workspace";
import { loadBranchOrders } from "@/features/orders/data";
import { loadFloor } from "@/features/orders/floor-data";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Waiters" };

export default async function WaitersPage({
  params,
}: PageProps<"/dashboard/[slug]/waiters">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "service.handle");
  const branch = await getActiveBranch(ctx);
  if (!branch)
    return (
      <EmptyState
        title="No branch available"
        description="Create or activate a branch to manage its tables."
      />
    );

  const supabase = await getSupabaseServerClient();
  const canOrder = ctx.can("orders.manage", branch.id);
  const [floor, orders, menu, { data: settings }] = await Promise.all([
    loadFloor(ctx.restaurant.id, branch.id),
    loadBranchOrders(ctx.restaurant.id, branch.id, { includeDoneHours: 12 }),
    canOrder
      ? loadBranchMenu(supabase, ctx.restaurant.id, branch.id)
      : Promise.resolve({ categories: [] }),
    supabase
      .from("restaurant_settings")
      .select("kitchen_delay_minutes, prices_include_tax")
      .eq("restaurant_id", ctx.restaurant.id)
      .maybeSingle(),
  ]);

  return (
    <>
      <PageHeader
        title="Waiters"
        description={`${branch.name}. Tap a table to open it, take an order or close it.`}
      />
      <WaiterWorkspace
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        floor={floor.floor}
        pendingGuests={floor.pendingGuests}
        serviceRequests={floor.serviceRequests}
        orders={orders}
        menu={menu}
        currency={ctx.restaurant.currency}
        pricesIncludeTax={settings?.prices_include_tax ?? false}
        delayMinutes={settings?.kitchen_delay_minutes ?? 20}
        can={{
          manage: canOrder,
          kitchen: ctx.can("kitchen.update", branch.id),
          serve: canOrder || ctx.can("service.handle", branch.id),
          sessions: ctx.can("tables.sessions", branch.id),
          service: ctx.can("service.handle", branch.id),
        }}
      />
    </>
  );
}
