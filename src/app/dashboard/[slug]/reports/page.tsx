import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { loadReportsExportData } from "@/features/ops/analytics-data";
import { ReportsView } from "@/features/ops/components/reports-view";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ params }: PageProps<"/dashboard/[slug]/reports">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "reports.export");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to export reports." />;

  const data = await loadReportsExportData(branch.id, 30);
  return (
    <>
      <PageHeader title="Reports" description={`${branch.name}. Download CSV exports for accounting and stock audits.`} />
      <ReportsView
        slug={ctx.restaurant.slug}
        invoices={data.invoices as Record<string, unknown>[]}
        payments={data.payments as Record<string, unknown>[]}
        movements={data.movements as Record<string, unknown>[]}
      />
    </>
  );
}
