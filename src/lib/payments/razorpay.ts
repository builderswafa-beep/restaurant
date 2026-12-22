import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NewPaymentLink, PaymentEvent, PaymentLink } from "./link";

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function isRazorpayWebhookConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature.trim(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

type Json = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const whole = (v: unknown) => (typeof v === "number" ? v : null);

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Json> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured");
  const res = await fetch(`https://api.razorpay.com/v1/payment_links${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Razorpay ${method} failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return (await res.json()) as Json;
}

function toLink(data: Json): PaymentLink {
  const id = text(data.id);
  if (!id) throw new Error("Razorpay returned no payment link");
  return { id, url: text(data.short_url), state: data.status === "created" ? "open" : data.status === "paid" ? "paid" : "closed" };
}

/** Creates a payment page the customer opens on their own phone. */
export async function createRazorpayLink(input: NewPaymentLink): Promise<PaymentLink> {
  return toLink(
    await call("POST", "", {
      amount: input.amountMinor,
      currency: input.currency.toUpperCase(),
      accept_partial: false,
      description: input.description,
      reference_id: input.reference,
      expire_by: Math.floor(input.expiresAt.getTime() / 1000),
      reminder_enable: false,
      callback_url: input.returnUrl,
      callback_method: "get",
      notes: input.metadata,
    }),
  );
}

export async function getRazorpayLink(id: string): Promise<PaymentLink> {
  return toLink(await call("GET", `/${encodeURIComponent(id)}`));
}

export async function cancelRazorpayLink(id: string): Promise<void> {
  await call("POST", `/${encodeURIComponent(id)}/cancel`);
}

/** Reads a (signature-checked) Razorpay event. Null = an event we don't act on. */
export function readRazorpayEvent(event: Json): PaymentEvent | null {
  const payload = (event.payload ?? {}) as Record<string, { entity?: Json } | undefined>;
  const payment = payload.payment?.entity ?? {};
  const link = payload.payment_link?.entity ?? {};
  switch (event.event) {
    case "payment_link.paid":
      return { status: "succeeded", orderId: text(link.id), paymentId: text(payment.id), amountMinor: whole(link.amount_paid) ?? whole(link.amount) };
    case "payment_link.expired":
    case "payment_link.cancelled":
      return { status: "cancelled", orderId: text(link.id), paymentId: null, amountMinor: null };
    case "payment.captured":
    case "order.paid":
      return { status: "succeeded", orderId: text(payment.order_id), paymentId: text(payment.id), amountMinor: whole(payment.amount) };
    case "payment.failed":
      return {
        status: "failed", orderId: text(payment.order_id), paymentId: text(payment.id), amountMinor: whole(payment.amount),
        failureReason: text(payment.error_description) ?? undefined,
      };
    default:
      return null;
  }
}
