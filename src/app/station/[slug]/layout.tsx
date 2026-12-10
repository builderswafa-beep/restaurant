import type { Metadata } from "next";
import { ConfigRequired } from "@/components/config-required";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { getActiveBranch } from "@/features/dashboard/branch";
import { StationShell } from "@/features/stations/components/station-shell";
import { stationAccess } from "@/features/stations/stations";
import { accountLabel } from "@/features/staff/staff-login";
import { getStaffContext } from "@/lib/auth/session";
import { restaurantLogoUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: { template: "%s · Station", default: "Station" } };

export default async function StationLayout({ children, params }: LayoutProps<"/station/[slug]">) {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  const { slug } = await params;
  const ctx = await getStaffContext(slug);
  const branch = await getActiveBranch(ctx);
  const access = stationAccess((p) => ctx.can(p));

  // Unread notifications for the bell (same rule as the dashboard; RLS decides visibility).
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

  return (
    <StationShell
      slug={ctx.restaurant.slug}
      restaurantName={ctx.restaurant.name}
      logoUrl={restaurantLogoUrl(ctx.restaurant.logo_path)}
      userEmail={accountLabel(ctx.user.email)}
      roleNames={ctx.roleNames}
      stations={access.stations}
      canManageMenu={access.stationOnly && access.extraSegments.has("menu")}
      canOpenDashboard={ctx.can("dashboard.view")}
      branches={ctx.branches.map((b) => ({ id: b.id, name: b.name, isActive: b.is_active }))}
      activeBranchId={branch?.id ?? null}
      restaurantId={ctx.restaurant.id}
      userId={ctx.user.id}
      unreadCount={Math.max(0, recentIds.length - (read ?? 0))}
    >
      {children}
    </StationShell>
  );
}
