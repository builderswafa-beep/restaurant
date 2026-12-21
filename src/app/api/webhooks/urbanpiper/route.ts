import { NextResponse, after } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { WEBHOOK_SECRET_HEADER, sha256Hex } from "@/lib/delivery/urbanpiper";
import { classifyUrbanPiperEvent, ingestErrorIsPermanent, describeIngestError } from "@/features/delivery/webhook";
import { pushPendingStatusesQuietly } from "@/features/delivery/sync";
import type { Json } from "@/lib/supabase/database.types";

const MAX_BODY_BYTES = 1_000_000;

/**
 * UrbanPiper order relay + order status webhooks (Swiggy / Zomato).
 *
 * UrbanPiper does not sign webhook calls; it forwards custom headers registered
 * on the webhook. We register a random secret in `x-dineos-token` and store only
 * its SHA-256, which must match together with the `X-UPR-Biz-Id` business.
 * Unauthenticated calls are rejected before anything is written.
 */
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const bizId = req.headers.get("x-upr-biz-id")?.trim() ?? "";
  const secret = req.headers.get(WEBHOOK_SECRET_HEADER) ?? "";
  if (!/^[0-9]{1,20}$/.test(bizId) || secret.length < 16 || secret.length > 200) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = getSupabaseAdminClient();
  const { data: integrationId, error: authError } = await admin.rpc("resolve_delivery_webhook", { p_biz_id: bizId, p_secret_hash: sha256Hex(secret) });
  if (authError) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  if (!integrationId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const event = classifyUrbanPiperEvent(req.headers.get("x-upr-event-type"), payload);
  const { data: integration } = await admin.from("delivery_integrations").select("restaurant_id").eq("id", integrationId).single();
  const restaurantId = integration?.restaurant_id ?? null;

  if (event.kind === "order") {
    const { data, error } = await admin.rpc("ingest_urbanpiper_order", { p_integration: integrationId, p_payload: payload as Json });
    if (error) {
      const message = describeIngestError(error);
      await admin.rpc("log_delivery_webhook_event", {
        p_integration: integrationId,
        p_event_type: "order_placed",
        p_external_order_id: event.externalOrderId ?? undefined,
        p_status: "failed",
        p_error: message,
        p_payload: payload as Json,
      });
      // 422 is documented as "not retried": retrying cannot fix a mapping or a
      // wrong store. Other failures return 500 so UrbanPiper retries.
      return NextResponse.json({ error: message }, { status: ingestErrorIsPermanent(error) ? 422 : 500 });
    }
    const result = data as { order_id: string; duplicate: boolean };
    if (!result.duplicate) {
      await admin.rpc("log_delivery_webhook_event", {
        p_integration: integrationId,
        p_event_type: "order_placed",
        p_external_order_id: event.externalOrderId ?? undefined,
        p_status: "processed",
        p_payload: payload as Json,
      });
    }
    // Auto-accept queues "Acknowledged": send it once the response is out.
    if (restaurantId) after(() => pushPendingStatusesQuietly(restaurantId));
    // Documented: returning order_ref_id stores the POS order id on UrbanPiper.
    return NextResponse.json({ order_ref_id: result.order_id });
  }

  if (event.kind === "status") {
    const { data, error } = await admin.rpc("apply_urbanpiper_status", { p_integration: integrationId, p_payload: payload as Json });
    if (error) return NextResponse.json({ error: "status_update_failed" }, { status: 500 });
    return NextResponse.json(data ?? { ok: true });
  }

  // Store / item / rider callbacks: acknowledged, nothing to do yet.
  return NextResponse.json({ ok: true, ignored: true });
}
