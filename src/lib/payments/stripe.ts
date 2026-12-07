import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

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

export type StripePaymentIntentResult = {
  id: string;
  clientSecret: string;
  amount: number;
  currency: string;
  publishableKey: string | null;
};

export async function createStripePaymentIntent(input: {
  amountMinor: number;
  currency: string;
  metadata?: Record<string, string>;
}): Promise<StripePaymentIntentResult> {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error("Stripe is not configured");
  }
  const params = new URLSearchParams();
  params.set("amount", String(input.amountMinor));
  params.set("currency", input.currency.toLowerCase());
  params.set("automatic_payment_methods[enabled]", "true");
  if (input.metadata) {
    for (const [k, v] of Object.entries(input.metadata)) {
      params.set(`metadata[${k}]`, v);
    }
  }

  const res = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Stripe PaymentIntent failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { id: string; client_secret: string; amount: number; currency: string };
  return {
    id: data.id,
    clientSecret: data.client_secret,
    amount: data.amount,
    currency: data.currency,
    publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null,
  };
}
