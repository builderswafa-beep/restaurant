import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { SuppliersView } from "@/features/ops/components/suppliers-view";
import { loadSuppliersData } from "@/features/ops/inventory-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Suppliers and Purchasing" };

export default async function SuppliersPage({ params }: PageProps<"/dashboard/[slug]/suppliers">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "inventory.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to manage purchasing." />;

  const data = await loadSuppliersData(ctx.restaurant.id, branch.id);
  return (
    <>
      <PageHeader title="Suppliers" description={`${branch.name}. Vendors, purchase orders, and goods receipts.`} />
      <SuppliersView
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        currency={ctx.restaurant.currency}
        suppliers={data.suppliers}
        purchaseOrders={data.purchaseOrders}
        ingredients={data.ingredients}
        canManage={ctx.can("purchasing.manage", branch.id)}
      />
    </>
  );
}
