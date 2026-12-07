import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { CustomersView } from "@/features/ops/components/customers-view";
import { loadCustomersData } from "@/features/ops/crm-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ params }: PageProps<"/dashboard/[slug]/customers">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "customers.view");
  const customers = await loadCustomersData(ctx.restaurant.id);

  return (
    <>
      <PageHeader title="Customers" description="Guest directory, consent status, and loyalty balances." />
      <CustomersView
        slug={ctx.restaurant.slug}
        customers={customers}
        canManage={ctx.can("customers.manage")}
      />
    </>
  );
}
