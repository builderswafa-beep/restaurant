import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { verifyRazorpayWebhookSignature } from "@/lib/payments/razorpay";
import { verifyStripeWebhookSignature } from "@/lib/payments/stripe";

afterEach(() => {
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  delete process.env.STRIPE_WEBHOOK_SECRET;
});

describe("payment webhook signature verification", () => {
  it("verifies Razorpay HMAC-SHA256 signatures and rejects tampering", () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_test_secret_12345";
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } });
    const validSig = createHmac("sha256", "rzp_test_secret_12345").update(body, "utf8").digest("hex");

    expect(verifyRazorpayWebhookSignature(body, validSig)).toBe(true);
    expect(verifyRazorpayWebhookSignature(body + " ", validSig)).toBe(false);
    expect(verifyRazorpayWebhookSignature(body, "deadbeef")).toBe(false);
    expect(verifyRazorpayWebhookSignature(body, null)).toBe(false);
  });

  it("verifies Stripe timestamped v1 signatures and rejects expired or tampered payloads", () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_12345";
    const body = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded" });
    const nowSec = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", "whsec_test_12345").update(`${nowSec}.${body}`, "utf8").digest("hex");

    expect(verifyStripeWebhookSignature(body, `t=${nowSec},v1=${sig}`)).toBe(true);
    expect(verifyStripeWebhookSignature(body, `t=${nowSec},v1=wrong`)).toBe(false);

    const oldSec = nowSec - 600;
    const oldSig = createHmac("sha256", "whsec_test_12345").update(`${oldSec}.${body}`, "utf8").digest("hex");
    expect(verifyStripeWebhookSignature(body, `t=${oldSec},v1=${oldSig}`)).toBe(false);
  });
});
