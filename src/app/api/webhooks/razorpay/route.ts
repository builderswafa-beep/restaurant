import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { isRazorpayWebhookConfigured, verifyRazorpayWebhookSignature } from "@/lib/payments/razorpay";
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

  const eventType = typeof payload.event === "string" ? payload.event : "unknown";
  const eventIdHeader = req.headers.get("x-razorpay-event-id");
  const payEntity = ((payload.payload as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined)?.entity as
    | Record<string, unknown>
    | undefined;

  const providerPaymentId = typeof payEntity?.id === "string" ? payEntity.id : null;
  const providerOrderId = typeof payEntity?.order_id === "string" ? payEntity.order_id : null;
  const amountMinor = typeof payEntity?.amount === "number" ? payEntity.amount : null;
  const eventId = eventIdHeader || `${eventType}:${providerPaymentId ?? providerOrderId ?? Date.now()}`;

  const status =
    eventType === "payment.captured" || eventType === "order.paid"
      ? "succeeded"
      : eventType === "payment.failed"
        ? "failed"
        : null;


  if (!status) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("apply_verified_webhook_payment", {
    p_provider: "razorpay",
    p_event_id: eventId,
    p_event_type: eventType,
    p_payload: payload as Json,
    p_signature_valid: true,
    p_provider_order_id: providerOrderId ?? "",
    p_provider_payment_id: providerPaymentId ?? "",
    p_amount_minor: amountMinor ?? 0,
    p_status: status,
    p_failure_reason: typeof payEntity?.error_description === "string" ? payEntity.error_description : undefined,
  });

  if (error) {
    return NextResponse.json({ error: "webhook_processing_failed" }, { status: 500 });
  }
  return NextResponse.json(data ?? { ok: true });
}
