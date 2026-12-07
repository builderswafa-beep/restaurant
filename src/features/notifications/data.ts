import "server-only";
import type { StaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { StaffNotification } from "./shared";

/** Latest notifications this user may see (RLS decides), with their read state. */
export async function loadNotifications(ctx: StaffContext, limit = 100): Promise<StaffNotification[]> {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("notifications")
    .select("id, type, title, body, branch_id, created_at")
    .eq("restaurant_id", ctx.restaurant.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  const rows = data ?? [];
  if (!rows.length) return [];
  const { data: reads } = await supabase
    .from("notification_reads")
    .select("notification_id")
    .eq("user_id", ctx.user.id)
    .in("notification_id", rows.map((r) => r.id));
  const readIds = new Set((reads ?? []).map((r) => r.notification_id));
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    branchId: r.branch_id,
    createdAt: r.created_at,
    read: readIds.has(r.id),
  }));
}
