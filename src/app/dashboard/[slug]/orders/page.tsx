import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { OrdersBoard } from "@/features/orders/components/orders-board";
import { loadBranchOrders } from "@/features/orders/data";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Live orders" };

export default async function LiveOrdersPage({ params }: PageProps<"/dashboard/[slug]/orders">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "orders.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to see its orders." />;

  const supabase = await getSupabaseServerClient();
  const [orders, { data: settings }] = await Promise.all([
    loadBranchOrders(ctx.restaurant.id, branch.id, { includeDoneHours: 12 }),
    supabase.from("restaurant_settings").select("kitchen_delay_minutes").eq("restaurant_id", ctx.restaurant.id).maybeSingle(),
  ]);

  return (
    <>
      <PageHeader title="Live orders" description={`${branch.name}. New orders appear automatically; orders turn red when they pass the kitchen delay time.`} />
      <OrdersBoard
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        orders={orders}
        currency={ctx.restaurant.currency}
        delayMinutes={settings?.kitchen_delay_minutes ?? 20}
        can={{
          manage: ctx.can("orders.manage", branch.id),
          kitchen: ctx.can("kitchen.update", branch.id),
          serve: ctx.can("orders.manage", branch.id) || ctx.can("service.handle", branch.id),
        }}
      />
    </>
  );
}
