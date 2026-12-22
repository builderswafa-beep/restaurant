import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => ({
  invoice: {} as Record<string, unknown>,
  payments: [] as Record<string, unknown>[],
  rpc: vi.fn(),
  can: true,
}));
vi.mock("@/lib/auth/session", () => ({
  getStaffContext: async () => ({ restaurant: { id: "r1", name: "Test Kitchen" }, can: () => db.can }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({
    rpc: db.rpc,
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      let patch: Record<string, unknown> | null = null;
      const rows = () => db.payments.filter((p) => filters.every(([k, v]) => k === "invoice_id" || p[k] === v));
      const q = {
        select: () => q,
        update: (v: Record<string, unknown>) => ((patch = v), q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: table === "invoices" ? db.invoice : null }),
        then: (done: (r: unknown) => unknown) => {
          const hit = rows();
          if (patch) hit.forEach((p) => Object.assign(p, patch));
          return Promise.resolve({ data: hit, error: null }).then(done);
        },
      };
      return q;
    },
  }),
}));

import { DELETE, POST } from "@/app/api/pos/payments/route";
import { readRazorpayEvent } from "@/lib/payments/razorpay";
import { createStripeLink, readStripeEvent } from "@/lib/payments/stripe";
import { netOf } from "@/lib/payments/net";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { lastDaysRange } from "@/lib/time";

const INV = "3f0c6a52-7c0e-4b7e-9f57-0d5a3f1f2b11";
const KEY = "8b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const calls: { url: string; method: string; body: string }[] = [];
let linkState = "created";

beforeEach(() => {
  Object.assign(process.env, {
    RAZORPAY_KEY_ID: "id", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w", STRIPE_SECRET_KEY: "sk",
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k".repeat(24), NEXT_PUBLIC_APP_URL: "https://app.example",
  });
  db.invoice = { id: INV, restaurant_id: "r1", branch_id: "b1", invoice_number: "INV-1", currency: "INR", total_minor: 50000, paid_minor: 0, status: "issued" };
  db.payments = [];
  db.can = true;
  db.rpc.mockReset().mockResolvedValue({ data: "pay-row", error: null });
  calls.length = 0;
  linkState = "created";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method!, body: String(init.body ?? "") });
    if (url.includes("stripe")) return Response.json({ id: "cs_1", url: "https://checkout.stripe.com/c/1", status: "open" });
    return Response.json({ id: "plink_1", short_url: "https://rzp.io/i/1", status: linkState });
  });
});
afterEach(() => vi.unstubAllGlobals());

const send = (fn: (req: Request) => Promise<Response>, body: unknown) =>
  fn(new Request("https://app.example/api/pos/payments", { method: "POST", body: JSON.stringify(body) }));
const start = (over = {}) => send(POST, { slug: "t", invoiceId: INV, provider: "razorpay", amountMinor: 50000, idempotencyKey: KEY, ...over });
const pending = (over = {}) => ({ id: "p1", method: "online", status: "pending", provider: "razorpay", provider_order_id: "plink_1", amount_minor: 50000, ...over });

describe("online payment pages", () => {
  it("creates a page the customer can open and records it against the bill", async () => {
    const res = await start();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ paymentId: "pay-row", url: "https://rzp.io/i/1", amountMinor: 50000 });
    expect(JSON.parse(calls[0].body)).toMatchObject({ amount: 50000, currency: "INR", accept_partial: false, reference_id: KEY });
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_provider_order_id: "plink_1", p_amount_minor: 50000 });
  });

  it("shows the page that is already open instead of making a second one", async () => {
    db.payments = [pending()];
    expect(await (await start()).json()).toMatchObject({ paymentId: "p1", url: "https://rzp.io/i/1" });
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });

  it("closes the old page before opening one for another amount", async () => {
    db.payments = [pending()];
    expect((await start({ amountMinor: 20000 })).status).toBe(200);
    expect(calls.some((c) => c.url.endsWith("/plink_1/cancel"))).toBe(true);
    expect(db.payments[0].status).toBe("cancelled");
  });

  it("never cancels or replaces a page the customer has paid", async () => {
    db.payments = [pending()];
    linkState = "paid";
    expect((await start({ amountMinor: 20000 })).status).toBe(409);
    expect((await send(DELETE, { slug: "t", invoiceId: INV })).status).toBe(409);
    expect(db.payments[0].status).toBe("pending");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("closes the page again if it could not be recorded", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "invalid_transition" } });
    expect((await start()).status).toBe(409);
    expect(calls.at(-1)?.url).toMatch(/plink_1\/cancel$/);
  });

  it("refuses without permission, over the balance, or without a webhook secret", async () => {
    expect((await start({ amountMinor: 50001 })).status).toBe(422);
    db.can = false;
    expect((await start()).status).toBe(403);
    db.can = true;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    expect((await start()).status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it("asks Stripe for a hosted page", async () => {
    const link = await createStripeLink({
      amountMinor: 1999, currency: "USD", description: "Test · Bill 1", reference: KEY, expiresAt: new Date(1_800_000_000_000),
      returnUrl: "https://app.example/payment-complete", metadata: { invoice_id: INV },
    });
    expect(link).toEqual({ id: "cs_1", url: "https://checkout.stripe.com/c/1", state: "open" });
    const p = new URLSearchParams(calls[0].body);
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe("1999");
    expect(p.get("expires_at")).toBe("1800000000");
  });
});

describe("provider events", () => {
  it("reads Razorpay payment page events", () => {
    const link = { entity: { id: "plink_1", amount: 1000, amount_paid: 1000 } };
    expect(readRazorpayEvent({ event: "payment_link.paid", payload: { payment_link: link, payment: { entity: { id: "pay_1", order_id: "order_1" } } } }))
      .toEqual({ status: "succeeded", orderId: "plink_1", paymentId: "pay_1", amountMinor: 1000 });
    expect(readRazorpayEvent({ event: "payment_link.expired", payload: { payment_link: link } }))
      .toEqual({ status: "cancelled", orderId: "plink_1", paymentId: null, amountMinor: null });
    expect(readRazorpayEvent({ event: "refund.created", payload: {} })).toBeNull();
  });

  it("only treats a Stripe checkout as paid once the money is in", () => {
    const event = (type: string, payment_status: string) => ({ type, data: { object: { id: "cs_1", payment_intent: "pi_1", amount_total: 1999, payment_status } } });
    expect(readStripeEvent(event("checkout.session.completed", "paid"))).toEqual({ status: "succeeded", orderId: "cs_1", paymentId: "pi_1", amountMinor: 1999 });
    expect(readStripeEvent(event("checkout.session.completed", "unpaid"))).toBeNull();
    expect(readStripeEvent(event("checkout.session.async_payment_succeeded", "paid"))?.status).toBe("succeeded");
    expect(readStripeEvent(event("checkout.session.expired", "unpaid"))?.status).toBe("cancelled");
  });
});

describe("sales figures", () => {
  it("keeps the rest of a partly refunded payment", () => {
    expect(netOf({ amount_minor: 100000, refunds: [{ amount_minor: 5000, status: "succeeded" }, { amount_minor: 900, status: "failed" }] })).toBe(95000);
    expect(netOf({ amount_minor: 100000 })).toBe(100000);
  });

  it("reads past the 1,000-row limit and fails instead of returning part of the data", async () => {
    const all = Array.from({ length: 5321 }, (_, i) => i);
    const rows = await fetchAllRows(async (from, to) => ({ data: all.slice(from, to + 1), error: null }), "rows");
    expect(rows).toEqual(all);
    const broken = fetchAllRows(async (from, to) => (from >= 2000 ? { data: null, error: { message: "down" } } : { data: all.slice(from, to + 1), error: null }), "rows");
    await expect(broken).rejects.toThrow("down");
  });

  it("uses the restaurant's own calendar days", () => {
    // 01:30 on 22 December in India is still the 21st in UTC.
    const r = lastDaysRange("Asia/Kolkata", 30, new Date("2026-12-21T20:00:00Z"));
    expect(r.from).toBe("2026-11-23");
    expect(r.start.toISOString()).toBe("2026-11-22T18:30:00.000Z");
  });
});
