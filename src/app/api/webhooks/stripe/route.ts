import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { isStripeWebhookConfigured, verifyStripeWebhookSignature } from "@/lib/payments/stripe";
import type { Json } from "@/lib/supabase/database.types";

export async function POST(req: Request) {
  if (!isSupabaseConfigured() || !isStripeWebhookConfigured()) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }

  const rawBody = await req.text();
  const sigHeader = req.headers.get("stripe-signature");
  const signatureValid = verifyStripeWebhookSignature(rawBody, sigHeader);

  // Unsigned requests are rejected without any database write, so they can't fill the
  // event log or claim a real event id before the provider's genuine delivery arrives.
  if (!signatureValid) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const eventId = typeof payload.id === "string" ? payload.id : `stripe_${Date.now()}`;
  const eventType = typeof payload.type === "string" ? payload.type : "unknown";
  const obj = ((payload.data as Record<string, unknown> | undefined)?.object as Record<string, unknown> | undefined) ?? {};
  const providerOrderId = typeof obj.id === "string" ? obj.id : null;
  const amountMinor = typeof obj.amount_received === "number" ? obj.amount_received : typeof obj.amount === "number" ? obj.amount : null;

  const status =
    eventType === "payment_intent.succeeded"
      ? "succeeded"
      : eventType === "payment_intent.payment_failed"
        ? "failed"
        : eventType === "payment_intent.canceled"
          ? "cancelled"
          : null;


  if (!status) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("apply_verified_webhook_payment", {
    p_provider: "stripe",
    p_event_id: eventId,
    p_event_type: eventType,
    p_payload: payload as Json,
    p_signature_valid: true,
    p_provider_order_id: providerOrderId ?? "",
    p_provider_payment_id: providerOrderId ?? "",
    p_amount_minor: amountMinor ?? 0,
    p_status: status,
    p_failure_reason: typeof (obj.last_payment_error as Record<string, unknown> | undefined)?.message === "string"
      ? String((obj.last_payment_error as Record<string, unknown>).message)
      : undefined,
  });

  if (error) {
    return NextResponse.json({ error: "webhook_processing_failed" }, { status: 500 });
  }
  return NextResponse.json(data ?? { ok: true });
}
