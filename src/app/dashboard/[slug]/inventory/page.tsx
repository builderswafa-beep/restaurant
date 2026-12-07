import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { InventoryView } from "@/features/ops/components/inventory-view";
import { loadInventoryData } from "@/features/ops/inventory-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage({ params }: PageProps<"/dashboard/[slug]/inventory">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "inventory.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to manage inventory." />;

  const data = await loadInventoryData(ctx.restaurant.id, branch.id);
  return (
    <>
      <PageHeader title="Inventory" description={`${branch.name}. Stock levels, recipes, multi-branch transfers, and movement ledger.`} />
      <InventoryView
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        currency={ctx.restaurant.currency}
        ingredients={data.ingredients}
        movements={data.movements}
        transfers={data.transfers}
        branches={data.branches}
        recipes={data.recipes}
        menuItems={data.menuItems}
        canManage={ctx.can("inventory.manage", branch.id)}
      />
    </>
  );
}
