import type { Metadata } from "next";
import { EmptyState } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { KitchenDisplay } from "@/features/orders/components/kitchen-display";
import { loadKitchenTickets } from "@/features/orders/data";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kitchen display" };

export default async function KitchenPage({ params }: PageProps<"/dashboard/[slug]/kitchen">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "kitchen.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to use the kitchen display." />;

  const supabase = await getSupabaseServerClient();
  const [tickets, { data: stations }, { data: settings }] = await Promise.all([
    loadKitchenTickets(ctx.restaurant.id, branch.id),
    supabase
      .from("kitchen_stations")
      .select("id, name, color, branch_id")
      .eq("restaurant_id", ctx.restaurant.id)
      .eq("is_active", true)
      .or(`branch_id.is.null,branch_id.eq.${branch.id}`)
      .order("sort_order"),
    supabase.from("restaurant_settings").select("kitchen_delay_minutes").eq("restaurant_id", ctx.restaurant.id).maybeSingle(),
  ]);

  return (
    <>
      <div className="mb-5">
        <p className="text-muted-foreground text-sm font-medium">
          Kitchen display <span aria-hidden="true">👨‍🍳</span>
        </p>
        <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          What&apos;s{" "}
          <span className="relative inline-block whitespace-nowrap">
            cooking
            <svg aria-hidden="true" viewBox="0 0 120 12" preserveAspectRatio="none" className="text-primary absolute -bottom-1.5 left-0 h-2.5 w-full">
              <path d="M2 8 C 30 2, 70 2, 118 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
            </svg>
          </span>{" "}
          now
        </h1>
        <p className="text-muted-foreground mt-2.5 text-sm">
          <span className="text-foreground/80 font-medium">{branch.name}</span> · Tickets turn red after {settings?.kitchen_delay_minutes ?? 20} minutes.
        </p>
      </div>
      <KitchenDisplay
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        tickets={tickets}
        stations={(stations ?? []).map((s) => ({ id: s.id, name: s.name, color: s.color }))}
        delayMinutes={settings?.kitchen_delay_minutes ?? 20}
        canUpdate={ctx.can("kitchen.update", branch.id)}
      />
    </>
  );
}
