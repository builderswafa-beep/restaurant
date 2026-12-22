"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadCredentials, newWebhookSecret, sha256Hex, toggleStock, upsertWebhook } from "@/lib/delivery/urbanpiper";
import type { Json } from "@/lib/supabase/database.types";
import { describeIngestError } from "./webhook";
import { pushPendingStatuses } from "./sync";

const NO_PERMISSION = "You don't have permission to change delivery app settings.";

async function requireSettings(slug: string) {
  const ctx = await getStaffContext(slug);
  return ctx.can("settings.manage") ? ctx : null;
}

const deliverySettingsSchema = z.object({
  branchId: z.uuid(),
  bizId: z.string().trim().regex(/^[0-9]{1,20}$/, "The Biz ID is a number from UrbanPiper."),
  locationRefId: z.string().trim().min(1, "Enter the store's ref id.").max(100),
  apiBaseUrl: z
    .string()
    .trim()
    .regex(/^https:\/\/([a-z0-9-]+\.)*urbanpiper\.com$/, "Use the https://…urbanpiper.com address UrbanPiper gave you (no path)."),
  apiUsername: z.string().trim().max(120),
  apiKey: z.string().trim().max(200),
  enabled: z.boolean(),
  autoAccept: z.boolean(),
});
export type DeliverySettingsInput = z.infer<typeof deliverySettingsSchema>;

export async function saveDeliverySettingsAction(slug: string, input: DeliverySettingsInput): Promise<ActionResult> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  const parsed = deliverySettingsSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  if (v.apiKey && v.apiKey.length < 8) return fail("Please correct the highlighted fields.", { apiKey: ["That API key looks too short."] });
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("save_delivery_integration", {
    p_restaurant: ctx.restaurant.id,
    p_branch: v.branchId,
    p_biz_id: v.bizId,
    p_location_ref_id: v.locationRefId,
    p_api_base_url: v.apiBaseUrl,
    p_api_username: v.apiUsername,
    p_api_key: v.apiKey || undefined,
    p_enabled: v.enabled,
    p_auto_accept: v.autoAccept,
  });
  if (error) {
    if (error.details === "credentials_required") return fail("Enter the API username and API key before switching the integration on.");
    if (error.details === "biz_id_in_use") return fail("This UrbanPiper Biz ID is already connected to another restaurant.");
    if (error.message === "forbidden") return fail(NO_PERMISSION);
    return fail(describeDbError(error, "Could not save the settings."));
  }
  refresh();
  return ok(null, "Delivery app settings saved.");
}

async function webhookUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/api/webhooks/urbanpiper`;
}

/**
 * Generates a new webhook secret, registers (or updates) the order and status
 * webhooks on UrbanPiper with it, and stores only its hash. The secret is
 * returned once so the owner can also paste it into UrbanPiper by hand.
 */
export async function connectWebhooksAction(
  slug: string,
): Promise<ActionResult<{ url: string; header: string; secret: string; registered: boolean; registerError: string | null }>> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  const supabase = await getSupabaseServerClient();
  const { data: integration } = await supabase
    .from("delivery_integrations")
    .select("order_webhook_id, status_webhook_id")
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!integration) return fail("Save the UrbanPiper details first.");

  const url = await webhookUrl();
  const secret = newWebhookSecret();
  let registerError: string | null = null;
  let orderHook: string | null = null;
  let statusHook: string | null = null;

  if (!url.startsWith("https://")) {
    registerError = "UrbanPiper can only call a public https address. Open these settings on your live site to register the webhooks.";
  } else {
    const creds = await loadCredentials(ctx.restaurant.id);
    if (!creds) {
      registerError = "Save the API username and key to register the webhooks automatically.";
    } else {
      const order = await upsertWebhook(creds, { webhookId: integration.order_webhook_id, eventType: "order_placed", url, secret });
      if (!order.ok) registerError = order.error;
      else {
        orderHook = order.webhookId;
        const status = await upsertWebhook(creds, { webhookId: integration.status_webhook_id, eventType: "order_status_update", url, secret });
        if (!status.ok) registerError = status.error;
        else statusHook = status.webhookId;
      }
    }
  }

  const { error } = await supabase.rpc("set_delivery_webhook", {
    p_restaurant: ctx.restaurant.id,
    p_secret_hash: sha256Hex(secret),
    p_order_webhook_id: orderHook ?? undefined,
    p_status_webhook_id: statusHook ?? undefined,
  });
  if (error) return fail(describeDbError(error, "Could not save the webhook secret."));
  refresh();
  return ok(
    { url, header: "x-dineos-token", secret, registered: registerError === null, registerError },
    registerError === null ? "Webhooks registered with UrbanPiper." : "New webhook secret created.",
  );
}

const linkSchema = z
  .object({
    kind: z.enum(["item", "option"]),
    externalRef: z.string().trim().min(1, "Enter the UrbanPiper ref id.").max(100),
    externalTitle: z.string().trim().max(160),
    target: z.string().regex(/^(item|variant|addon):[0-9a-f-]{36}$/, "Choose what it is in your menu."),
  })
  .refine((v) => (v.kind === "item" ? v.target.startsWith("item:") : !v.target.startsWith("item:")), {
    message: "Items link to menu items; options link to a size/variant or an add-on.",
    path: ["target"],
  });
export type DeliveryLinkInput = z.infer<typeof linkSchema>;

export async function saveDeliveryLinkAction(slug: string, input: DeliveryLinkInput): Promise<ActionResult> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  const [type, id] = v.target.split(":") as ["item" | "variant" | "addon", string];
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("delivery_item_links").upsert(
    {
      restaurant_id: ctx.restaurant.id,
      provider: "urbanpiper",
      kind: v.kind,
      external_ref: v.externalRef,
      external_title: v.externalTitle || null,
      menu_item_id: type === "item" ? id : null,
      variant_id: type === "variant" ? id : null,
      addon_id: type === "addon" ? id : null,
    },
    { onConflict: "restaurant_id,provider,kind,external_ref" },
  );
  if (error) return fail(describeDbError(error, "Could not save the link."));
  refresh();
  return ok(null, "Link saved.");
}

export async function deleteDeliveryLinkAction(slug: string, linkId: string): Promise<ActionResult> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  if (!z.uuid().safeParse(linkId).success) return fail("Unknown link.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.from("delivery_item_links").delete().eq("id", linkId).eq("restaurant_id", ctx.restaurant.id).select("id");
  if (error) return fail(describeDbError(error, "Could not remove the link."));
  if (!data?.length) return fail("Unknown link.");
  refresh();
  return ok(null, "Link removed.");
}

/** Re-imports a failed order (e.g. after linking its items). */
export async function retryDeliveryEventAction(slug: string, eventId: string): Promise<ActionResult> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  if (!z.uuid().safeParse(eventId).success) return fail("Unknown event.");
  const supabase = await getSupabaseServerClient();
  // RLS (settings.manage) scopes the read to this restaurant.
  const { data: event } = await supabase
    .from("delivery_webhook_events")
    .select("id, integration_id, payload, status, event_type")
    .eq("id", eventId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!event || event.event_type !== "order_placed") return fail("Unknown event.");
  if (event.status === "processed") return ok(null, "This order is already imported.");

  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("ingest_urbanpiper_order", { p_integration: event.integration_id, p_payload: event.payload as Json });
  if (error) {
    const message = describeIngestError(error);
    await admin.rpc("log_delivery_webhook_event", {
      p_integration: event.integration_id,
      p_event_type: "order_placed",
      p_status: "failed",
      p_error: message,
      p_payload: event.payload as Json,
      p_event_id: event.id,
    });
    refresh();
    return fail(message);
  }
  await admin.rpc("log_delivery_webhook_event", {
    p_integration: event.integration_id,
    p_event_type: "order_placed",
    p_status: "processed",
    p_payload: event.payload as Json,
    p_event_id: event.id,
  });
  await pushPendingStatuses(ctx.restaurant.id);
  refresh();
  const result = data as { order_number?: string };
  return ok(null, `Imported as order #${result.order_number ?? ""}.`);
}

export async function pushDeliveryStatusesAction(slug: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage") && !ctx.can("orders.manage")) return fail(NO_PERMISSION);
  // Give failed updates another round.
  const admin = getSupabaseAdminClient();
  await admin.from("delivery_status_outbox").update({ attempts: 0 }).eq("restaurant_id", ctx.restaurant.id).eq("state", "failed");
  const { sent, failed } = await pushPendingStatuses(ctx.restaurant.id);
  refresh();
  if (failed) return fail(`${sent} sent, ${failed} still failing. See the error next to each update.`);
  return ok(null, sent ? `${sent} status update${sent === 1 ? "" : "s"} sent to UrbanPiper.` : "Nothing waiting to be sent.");
}

/**
 * Pushes Dinezoq stock to Swiggy & Zomato through UrbanPiper: sold-out or
 * unpublished items/add-ons are turned off, available ones on. Ref ids are the
 * linked UrbanPiper ids, or the Dinezoq ids for unlinked entries.
 */
export async function syncDeliveryStockAction(slug: string): Promise<ActionResult> {
  const ctx = await requireSettings(slug);
  if (!ctx) return fail(NO_PERMISSION);
  const creds = await loadCredentials(ctx.restaurant.id);
  if (!creds?.enabled) return fail("Switch the integration on with an API username and key first.");
  const supabase = await getSupabaseServerClient();
  const [{ data: items }, { data: addons }, { data: links }] = await Promise.all([
    supabase.from("menu_items").select("id, is_available, status").eq("restaurant_id", ctx.restaurant.id).neq("status", "archived"),
    supabase.from("addons").select("id, is_available").eq("restaurant_id", ctx.restaurant.id),
    supabase.from("delivery_item_links").select("kind, external_ref, menu_item_id, addon_id").eq("restaurant_id", ctx.restaurant.id),
  ]);
  // When the catalogue is linked by hand, only linked entries exist on UrbanPiper;
  // otherwise its ref ids are the Dinezoq ids.
  const handLinked = { item: (links ?? []).some((l) => l.kind === "item"), option: (links ?? []).some((l) => l.kind === "option" && l.addon_id) };
  const refsFor = (kind: "item" | "option", id: string) => {
    const linked = (links ?? []).filter((l) => l.kind === kind && (kind === "item" ? l.menu_item_id === id : l.addon_id === id)).map((l) => l.external_ref);
    return linked.length || handLinked[kind] ? linked : [id];
  };
  const itemOn = (items ?? []).filter((i) => i.is_available && i.status === "published").flatMap((i) => refsFor("item", i.id));
  const itemOff = (items ?? []).filter((i) => !i.is_available || i.status !== "published").flatMap((i) => refsFor("item", i.id));
  const optOn = (addons ?? []).filter((a) => a.is_available).flatMap((a) => refsFor("option", a.id));
  const optOff = (addons ?? []).filter((a) => !a.is_available).flatMap((a) => refsFor("option", a.id));

  const results = [
    ...(itemOff.length ? await toggleStock(creds, { kind: "item", refIds: itemOff, available: false }) : []),
    ...(itemOn.length ? await toggleStock(creds, { kind: "item", refIds: itemOn, available: true }) : []),
    ...(optOff.length ? await toggleStock(creds, { kind: "option", refIds: optOff, available: false }) : []),
    ...(optOn.length ? await toggleStock(creds, { kind: "option", refIds: optOn, available: true }) : []),
  ];
  const failed = results.find((r) => !r.ok);
  if (failed) return fail(`UrbanPiper: ${failed.error}`);
  return ok(null, `Stock sent: ${itemOff.length + optOff.length} off, ${itemOn.length + optOn.length} on. Swiggy and Zomato update in a few minutes.`);
}
