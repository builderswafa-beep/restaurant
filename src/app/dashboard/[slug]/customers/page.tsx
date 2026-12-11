import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { CustomerOffersPanel } from "@/features/ops/components/customer-offers-panel";
import { CustomersView } from "@/features/ops/components/customers-view";
import { loadCustomersData, loadOffersData } from "@/features/ops/crm-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ params }: PageProps<"/dashboard/[slug]/customers">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "customers.view");
  const [customers, offers] = await Promise.all([loadCustomersData(ctx.restaurant.id), loadOffersData(ctx.restaurant.id)]);

  return (
    <>
      <PageHeader title="Customers" description="Guest directory, consent status, and loyalty balances. Tap a customer to view or edit them." />
      <div className="mb-4">
        <CustomerOffersPanel
          slug={ctx.restaurant.slug}
          members={offers.members}
          offers={offers.offers}
          coupons={offers.coupons}
          canManage={ctx.can("customers.manage")}
        />
      </div>
      <CustomersView
        slug={ctx.restaurant.slug}
        currency={ctx.restaurant.currency}
        customers={customers}
        canManage={ctx.can("customers.manage")}
      />
    </>
  );
}
