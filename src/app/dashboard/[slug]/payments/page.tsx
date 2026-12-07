import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { loadPaymentsLedger } from "@/features/billing/data";
import { PaymentsLedger } from "@/features/billing/components/payments-ledger";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage({ params }: PageProps<"/dashboard/[slug]/payments">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "billing.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) {
    return <EmptyState title="No branch available" description="Create or activate a branch to view payments." />;
  }

  const { invoices, registers } = await loadPaymentsLedger(branch.id);

  return (
    <>
      <PageHeader
        title="Payments"
        description={`${branch.name}. Invoices, payment records, refunds, and cash register reconciliations.`}
      />
      <PaymentsLedger
        slug={ctx.restaurant.slug}
        currency={ctx.restaurant.currency}
        timezone={branch.timezone ?? ctx.restaurant.timezone}
        invoices={invoices}
        registers={registers}
        canRefund={ctx.can("billing.refund", branch.id)}
      />
    </>
  );
}
