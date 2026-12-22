import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadCredentials, updateOrderStatus, type OutboundStatus } from "@/lib/delivery/urbanpiper";

const MAX_ATTEMPTS = 5;

/**
 * Pushes queued Dinezoq status changes (Acknowledged / Food Ready / Cancelled) to
 * UrbanPiper, oldest first. Updates for one order stop at the first failure so
 * they never arrive out of order. Safe to run concurrently: UrbanPiper treats a
 * repeated status as already applied.
 */
export async function pushPendingStatuses(restaurantId: string): Promise<{ sent: number; failed: number }> {
  const admin = getSupabaseAdminClient();
  const { data: rows } = await admin
    .from("delivery_status_outbox")
    .select("id, delivery_order_id, new_status, reason_code, message, extra, attempts, delivery_orders!inner(external_order_id)")
    .eq("restaurant_id", restaurantId)
    .neq("state", "sent")
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(50);
  if (!rows?.length) return { sent: 0, failed: 0 };

  const creds = await loadCredentials(restaurantId);
  if (!creds?.enabled) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const blocked = new Set<string>();
  for (const row of rows) {
    if (blocked.has(row.delivery_order_id)) continue;
    const external = (row.delivery_orders as unknown as { external_order_id: string }).external_order_id;
    const extra = row.extra && typeof row.extra === "object" && !Array.isArray(row.extra) ? (row.extra as Record<string, unknown>) : {};
    const res = await updateOrderStatus(creds, external, {
      status: row.new_status as OutboundStatus,
      message: row.message ?? `${row.new_status} in Dinezoq`,
      reasonCode: row.reason_code,
      extra,
    });
    if (res.ok) {
      sent += 1;
      await admin.from("delivery_status_outbox").update({ state: "sent", sent_at: new Date().toISOString(), last_error: null, attempts: row.attempts + 1 }).eq("id", row.id);
    } else {
      failed += 1;
      blocked.add(row.delivery_order_id);
      await admin
        .from("delivery_status_outbox")
        .update({ state: "failed", attempts: row.attempts + 1, last_error: (res.error ?? "Failed").slice(0, 300) })
        .eq("id", row.id);
    }
  }
  return { sent, failed };
}

/** For `after()` callbacks: never throws (missing server key, network), the outbox keeps the work. */
export async function pushPendingStatusesQuietly(restaurantId: string): Promise<void> {
  try {
    await pushPendingStatuses(restaurantId);
  } catch (err) {
    console.error("[delivery] status push failed", err instanceof Error ? err.message : "unknown error");
  }
}
