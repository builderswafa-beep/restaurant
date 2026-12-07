import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createRazorpayOrder, isRazorpayConfigured } from "@/lib/payments/razorpay";
import { createStripePaymentIntent, isStripeConfigured } from "@/lib/payments/stripe";

const bodySchema = z.object({
  slug: z.string().min(1),
  invoiceId: z.uuid(),
  provider: z.enum(["razorpay", "stripe"]),
  amountMinor: z.number().int().positive(),
  idempotencyKey: z.string().min(8).max(100),
});

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payment request" }, { status: 400 });
  }

  const { slug, invoiceId, provider, amountMinor, idempotencyKey } = parsed.data;
  const ctx = await getStaffContext(slug);

  if (provider === "razorpay" && !isRazorpayConfigured()) {
    return NextResponse.json({ error: "Razorpay keys are not configured on the server." }, { status: 503 });
  }
  if (provider === "stripe" && !isStripeConfigured()) {
    return NextResponse.json({ error: "Stripe keys are not configured on the server." }, { status: 503 });
  }

  const admin = getSupabaseAdminClient();
  const { data: invoice } = await admin
    .from("invoices")
    .select("id, restaurant_id, branch_id, invoice_number, currency, total_minor, paid_minor, status")
    .eq("id", invoiceId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  if (!ctx.can("billing.manage", invoice.branch_id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!["issued", "partially_paid"].includes(invoice.status)) {
    return NextResponse.json({ error: "Issue the invoice before collecting online payment." }, { status: 409 });
  }
  const balance = Number(invoice.total_minor) - Number(invoice.paid_minor);
  if (amountMinor > balance) {
    return NextResponse.json({ error: "Amount exceeds remaining balance." }, { status: 422 });
  }

  try {
    if (provider === "razorpay") {
      const order = await createRazorpayOrder({
        amountMinor,
        currency: invoice.currency,
        receipt: invoice.invoice_number ?? invoice.id,
        notes: { invoice_id: invoice.id, restaurant_id: invoice.restaurant_id },
      });
      const { error } = await admin.rpc("create_online_payment_intent", {
        p_invoice_id: invoice.id,
        p_provider: "razorpay",
        p_amount_minor: amountMinor,
        p_provider_order_id: order.id,
        p_idempotency_key: idempotencyKey,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ provider: "razorpay", order });
    }

    const intent = await createStripePaymentIntent({
      amountMinor,
      currency: invoice.currency,
      metadata: { invoice_id: invoice.id, restaurant_id: invoice.restaurant_id },
    });
    const { error } = await admin.rpc("create_online_payment_intent", {
      p_invoice_id: invoice.id,
      p_provider: "stripe",
      p_amount_minor: amountMinor,
      p_provider_order_id: intent.id,
      p_idempotency_key: idempotencyKey,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ provider: "stripe", intent });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not create online payment." },
      { status: 502 },
    );
  }
}
