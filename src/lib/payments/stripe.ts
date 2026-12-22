import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NewPaymentLink, PaymentEvent, PaymentLink } from "./link";

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function isStripeWebhookConfigured(): boolean {
  return Boolean(process.env.STRIPE_WEBHOOK_SECRET);
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  sigHeader: string | null,
  toleranceSeconds = 300,
): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !sigHeader) return false;

  const parts = sigHeader.split(",").map((p) => p.trim());
  const timestampPart = parts.find((p) => p.startsWith("t="));
  const v1Sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!timestampPart || v1Sigs.length === 0) return false;

  const ts = Number(timestampPart.slice(2));
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > toleranceSeconds) return false;

  const signedPayload = `${ts}.${rawBody}`;
  const expected = createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");

  return v1Sigs.some((sig) => {
    const sigBuf = Buffer.from(sig, "utf8");
    return sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf);
  });
}

type Json = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const whole = (v: unknown) => (typeof v === "number" ? v : null);

async function call(method: "GET" | "POST", path: string, params?: Record<string, string>, idempotencyKey?: string): Promise<Json> {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) throw new Error("Stripe is not configured");
  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: params ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Stripe ${method} failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return (await res.json()) as Json;
}

function toLink(data: Json): PaymentLink {
  const id = text(data.id);
  if (!id) throw new Error("Stripe returned no checkout page");
  return { id, url: text(data.url), state: data.status === "open" ? "open" : data.status === "complete" ? "paid" : "closed" };
}

/** Creates a hosted checkout page the customer opens on their own phone. */
export async function createStripeLink(input: NewPaymentLink): Promise<PaymentLink> {
  const params: Record<string, string> = {
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": input.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(input.amountMinor),
    "line_items[0][price_data][product_data][name]": input.description,
    client_reference_id: input.reference,
    expires_at: String(Math.floor(input.expiresAt.getTime() / 1000)),
    success_url: input.returnUrl,
  };
  for (const [k, v] of Object.entries(input.metadata)) params[`metadata[${k}]`] = v;
  return toLink(await call("POST", "", params, input.reference));
}

export async function getStripeLink(id: string): Promise<PaymentLink> {
  return toLink(await call("GET", `/${encodeURIComponent(id)}`));
}

export async function cancelStripeLink(id: string): Promise<void> {
  await call("POST", `/${encodeURIComponent(id)}/expire`);
}

/** Reads a (signature-checked) Stripe event. Null = an event we don't act on. */
export function readStripeEvent(event: Json): PaymentEvent | null {
  const obj = ((event.data as Json | undefined)?.object as Json | undefined) ?? {};
  const type = text(event.type) ?? "";
  if (type.startsWith("checkout.session.")) {
    const base = { orderId: text(obj.id), paymentId: text(obj.payment_intent), amountMinor: whole(obj.amount_total) };
    // "completed" also fires for bank methods that settle later; those are still unpaid.
    if (type === "checkout.session.completed") return obj.payment_status === "paid" ? { status: "succeeded", ...base } : null;
    if (type === "checkout.session.async_payment_succeeded") return { status: "succeeded", ...base };
    if (type === "checkout.session.async_payment_failed") return { status: "failed", ...base, failureReason: "The bank payment failed." };
    if (type === "checkout.session.expired") return { status: "cancelled", ...base };
    return null;
  }
  const base = { orderId: text(obj.id), paymentId: text(obj.id), amountMinor: whole(obj.amount_received) ?? whole(obj.amount) };
  if (type === "payment_intent.succeeded") return { status: "succeeded", ...base };
  if (type === "payment_intent.canceled") return { status: "cancelled", ...base };
  if (type === "payment_intent.payment_failed") {
    return { status: "failed", ...base, failureReason: text((obj.last_payment_error as Json | null | undefined)?.message) ?? undefined };
  }
  return null;
}
