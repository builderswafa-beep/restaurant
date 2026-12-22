import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { isRazorpayWebhookConfigured, readRazorpayEvent, verifyRazorpayWebhookSignature } from "@/lib/payments/razorpay";
import type { Json } from "@/lib/supabase/database.types";

export async function POST(req: Request) {
  if (!isSupabaseConfigured() || !isRazorpayWebhookConfigured()) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature");
  const signatureValid = verifyRazorpayWebhookSignature(rawBody, signature);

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

  const event = readRazorpayEvent(payload);
  if (!event) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const eventType = String(payload.event);
  const eventId =
    req.headers.get("x-razorpay-event-id") || `${eventType}:${event.paymentId ?? event.orderId ?? Date.now()}`;

  // A missing id must reach the database as null: an empty string would match, or
  // clash with, another payment that has none. (The generated types omit null.)
  const orNull = (v: string | null) => v as string;
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("apply_verified_webhook_payment", {
    p_provider: "razorpay",
    p_event_id: eventId,
    p_event_type: eventType,
    p_payload: payload as Json,
    p_signature_valid: true,
    p_provider_order_id: orNull(event.orderId),
    p_provider_payment_id: orNull(event.paymentId),
    p_amount_minor: event.amountMinor ?? 0,
    p_status: event.status,
    p_failure_reason: event.failureReason,
  });

  if (error) {
    return NextResponse.json({ error: "webhook_processing_failed" }, { status: 500 });
  }
  return NextResponse.json(data ?? { ok: true });
}
