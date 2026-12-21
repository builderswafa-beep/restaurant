import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { DeliverySettingsData } from "./components/delivery-settings";

/** Everything the "Delivery apps" settings tab shows. RLS limits it to settings.manage. */
export async function loadDeliverySettings(restaurantId: string): Promise<DeliverySettingsData> {
  const supabase = await getSupabaseServerClient();
  const [integration, branches, links, items, variants, addons, events, outbox] = await Promise.all([
    supabase.from("delivery_integrations").select("*").eq("restaurant_id", restaurantId).maybeSingle(),
    supabase.from("branches").select("id, name").eq("restaurant_id", restaurantId).order("name"),
    supabase.from("delivery_item_links").select("*").eq("restaurant_id", restaurantId).order("external_title"),
    supabase.from("menu_items").select("id, name").eq("restaurant_id", restaurantId).neq("status", "archived").order("name"),
    supabase.from("menu_item_variants").select("id, name, item_id").eq("restaurant_id", restaurantId).eq("is_active", true),
    supabase.from("addons").select("id, name").eq("restaurant_id", restaurantId).order("name"),
    supabase
      .from("delivery_webhook_events")
      .select("id, created_at, external_order_id, status, error, event_type")
      .eq("restaurant_id", restaurantId)
      .eq("event_type", "order_placed")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("delivery_status_outbox")
      .select("id, new_status, state, last_error, delivery_orders(channel_order_id)")
      .eq("restaurant_id", restaurantId)
      .neq("state", "sent")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const itemName = new Map((items.data ?? []).map((i) => [i.id, i.name]));
  const variantLabel = new Map((variants.data ?? []).map((v) => [v.id, `${itemName.get(v.item_id) ?? "Item"} · ${v.name}`]));
  const addonName = new Map((addons.data ?? []).map((a) => [a.id, a.name]));
  const i = integration.data;

  return {
    integration: i
      ? {
          branchId: i.branch_id,
          bizId: i.biz_id,
          locationRefId: i.location_ref_id,
          apiBaseUrl: i.api_base_url,
          apiUsername: i.api_username ?? "",
          apiKeySet: i.api_key_set,
          enabled: i.enabled,
          autoAccept: i.auto_accept,
          webhookSecretSetAt: i.webhook_secret_set_at,
          webhooksRegistered: Boolean(i.order_webhook_id && i.status_webhook_id),
          lastOrderAt: i.last_order_at,
        }
      : null,
    branches: branches.data ?? [],
    links: (links.data ?? []).map((l) => ({
      id: l.id,
      kind: l.kind === "option" ? "option" : "item",
      externalRef: l.external_ref,
      externalTitle: l.external_title,
      targetLabel:
        (l.menu_item_id && itemName.get(l.menu_item_id)) ||
        (l.variant_id && variantLabel.get(l.variant_id)) ||
        (l.addon_id && `Add-on · ${addonName.get(l.addon_id) ?? ""}`) ||
        "Removed from menu",
    })),
    targets: [
      ...(items.data ?? []).map((m) => ({ value: `item:${m.id}`, label: m.name, kind: "item" as const })),
      ...(variants.data ?? [])
        .map((v) => ({ value: `variant:${v.id}`, label: `Size · ${variantLabel.get(v.id)}`, kind: "option" as const }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      ...(addons.data ?? []).map((a) => ({ value: `addon:${a.id}`, label: `Add-on · ${a.name}`, kind: "option" as const })),
    ],
    events: (events.data ?? []).map((e) => ({
      id: e.id,
      createdAt: e.created_at,
      externalOrderId: e.external_order_id,
      status: e.status,
      error: e.error,
      eventType: e.event_type,
    })),
    outbox: {
      pending: (outbox.data ?? []).filter((o) => o.state === "pending").length,
      failed: (outbox.data ?? [])
        .filter((o) => o.state === "failed")
        .map((o) => ({
          id: o.id,
          status: o.new_status,
          error: o.last_error,
          channelOrderId: (o.delivery_orders as unknown as { channel_order_id: string | null } | null)?.channel_order_id ?? null,
        })),
    },
  };
}
