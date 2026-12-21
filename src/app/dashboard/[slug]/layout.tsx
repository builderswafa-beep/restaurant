import { ConfigRequired } from "@/components/config-required";
import { isAssistantConfigured } from "@/features/assistant/agent";
import { AssistantPanel } from "@/features/assistant/components/assistant-panel";
import { getActiveBranch } from "@/features/dashboard/branch";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
import { NAV_ITEMS } from "@/features/dashboard/nav";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { stationAccess, stationRedirect } from "@/features/stations/stations";
import { accountLabel } from "@/features/staff/staff-login";
import { getStaffContext } from "@/lib/auth/session";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { restaurantLogoUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export default async function RestaurantDashboardLayout({ children, params }: LayoutProps<"/dashboard/[slug]">) {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  const { slug } = await params;
  const ctx = await getStaffContext(slug);
  // Floor staff stay on their station screens (see stationAccess).
  const access = stationAccess((p) => ctx.can(p));
  if (access.stationOnly) {
    const path = (await headers()).get("x-dineos-path") ?? "";
    const segment = path.split("/")[3] ?? "";
    const target = stationRedirect(ctx.restaurant.slug, segment, access);
    if (target) redirect(target);
  }
  const branch = await getActiveBranch(ctx);

  // Unread notifications visible to this user (RLS decides visibility).
  const supabase = await getSupabaseServerClient();
  const { data: recent } = await supabase
    .from("notifications")
    .select("id")
    .eq("restaurant_id", ctx.restaurant.id)
    .order("created_at", { ascending: false })
    .limit(100);
  const recentIds = (recent ?? []).map((n) => n.id);
  const { count: read } = recentIds.length
    ? await supabase
        .from("notification_reads")
        .select("notification_id", { count: "exact", head: true })
        .eq("user_id", ctx.user.id)
        .in("notification_id", recentIds)
    : { count: 0 };
  const total = recentIds.length;

  const nav = NAV_ITEMS.filter(
    (item) =>
      item.ready &&
      (item.permission === null || ctx.can(item.permission)) &&
      (!access.stationOnly || access.extraSegments.has(item.segment)),
  );

  return (
    <DashboardShell
      slug={ctx.restaurant.slug}
      restaurantName={ctx.restaurant.name}
      logoUrl={restaurantLogoUrl(ctx.restaurant.logo_path)}
      userEmail={accountLabel(ctx.user.email) ?? null}
      roleNames={ctx.roleNames}
      nav={nav}
      branches={ctx.branches.map((b) => ({ id: b.id, name: b.name, isActive: b.is_active }))}
      activeBranchId={branch?.id ?? null}
      restaurantId={ctx.restaurant.id}
      userId={ctx.user.id}
      stations={access.stations}
      unreadCount={Math.max(0, (total ?? 0) - (read ?? 0))}
    >
      {children}
      <AssistantPanel slug={ctx.restaurant.slug} enabled={isAssistantConfigured()} />
    </DashboardShell>
  );
}
