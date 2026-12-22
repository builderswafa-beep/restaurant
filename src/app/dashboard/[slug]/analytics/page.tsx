import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { loadAnalyticsData } from "@/features/ops/analytics-data";
import { AnalyticsView } from "@/features/ops/components/analytics-view";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage({ params }: PageProps<"/dashboard/[slug]/analytics">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "analytics.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to view analytics." />;

  const data = await loadAnalyticsData(branch.id, branch.timezone ?? ctx.restaurant.timezone, 30);
  return (
    <>
      <PageHeader title="Analytics" description={`${branch.name}. Live sales, top dishes, and payment trends (last 30 days).`} />
      <AnalyticsView currency={ctx.restaurant.currency} data={data} />
    </>
  );
}
