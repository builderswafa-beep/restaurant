import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { PAYMENT_LINK_MINUTES } from "@/lib/payments/link";
import { cancelPaymentLink, createPaymentLink, getPaymentLink, isOnlineProviderReady, type OnlineProvider } from "@/lib/payments/online";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const base = z.object({ slug: z.string().min(1), invoiceId: z.uuid() });
const createSchema = base.extend({
  provider: z.enum(["razorpay", "stripe"]),
  amountMinor: z.number().int().positive(),
  idempotencyKey: z.uuid(),
});

const reply = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Loads the bill for a signed-in cashier, or the response that refuses it. */
async function loadBill(slug: string, invoiceId: string) {
  const ctx = await getStaffContext(slug);
  const admin = getSupabaseAdminClient();
  const { data: invoice } = await admin
    .from("invoices")
    .select("id, restaurant_id, branch_id, invoice_number, currency, total_minor, paid_minor, status")
    .eq("id", invoiceId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!invoice) return { refused: reply("Bill not found.", 404) };
  if (!ctx.can("billing.manage", invoice.branch_id)) return { refused: reply("You don't have permission to take payments.", 403) };
  return { refused: null, ctx, admin, invoice };
}

type Admin = ReturnType<typeof getSupabaseAdminClient>;

async function openLinks(admin: Admin, invoiceId: string) {
  const { data, error } = await admin
    .from("payments")
    .select("id, provider, provider_order_id, amount_minor, created_at")
    .eq("invoice_id", invoiceId)
    .eq("method", "online")
    .eq("status", "pending");
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * Closes a link at the provider first, then here, so a link shown as cancelled can
 * no longer be paid. Returns false when the customer has already paid it.
 */
async function closeLink(admin: Admin, p: Awaited<ReturnType<typeof openLinks>>[number]): Promise<boolean> {
  if (p.provider_order_id) {
    const provider = p.provider as OnlineProvider;
    const link = await getPaymentLink(provider, p.provider_order_id);
    if (link.state === "paid") return false;
    if (link.state === "open") await cancelPaymentLink(provider, p.provider_order_id);
  }
  const { error } = await admin.from("payments").update({ status: "cancelled" }).eq("id", p.id).eq("status", "pending");
  if (error) throw new Error(error.message);
  return true;
}

const ALREADY_PAID = "The customer has just paid. The bill updates in a moment.";

/** Creates (or returns the open) payment page for a bill. */
export async function POST(req: Request) {
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply("Invalid payment request.", 400);
  const { slug, invoiceId, provider, amountMinor, idempotencyKey } = parsed.data;

  const bill = await loadBill(slug, invoiceId);
  if (bill.refused) return bill.refused;
  const { ctx, admin, invoice } = bill;
  if (!isOnlineProviderReady(provider)) return reply("Online payment isn't set up yet.", 503);
  if (!["issued", "partially_paid"].includes(invoice.status)) return reply("Issue the bill before collecting an online payment.", 409);
  if (amountMinor > Number(invoice.total_minor) - Number(invoice.paid_minor)) return reply("That is more than the amount due.", 422);

  try {
    for (const p of await openLinks(admin, invoice.id)) {
      if (p.provider === provider && Number(p.amount_minor) === amountMinor && p.provider_order_id) {
        const link = await getPaymentLink(provider, p.provider_order_id);
        if (link.state === "open" && link.url) return NextResponse.json({ paymentId: p.id, url: link.url, amountMinor });
      }
      if (!(await closeLink(admin, p))) return reply(ALREADY_PAID, 409);
    }

    const link = await createPaymentLink(provider, {
      amountMinor,
      currency: invoice.currency,
      description: `${ctx.restaurant.name}${invoice.invoice_number ? ` · Bill ${invoice.invoice_number}` : ""}`,
      reference: idempotencyKey,
      expiresAt: new Date(Date.now() + PAYMENT_LINK_MINUTES * 60_000),
      returnUrl: new URL("/payment-complete", publicEnv().NEXT_PUBLIC_APP_URL).toString(),
      metadata: { invoice_id: invoice.id, restaurant_id: invoice.restaurant_id },
    });
    if (!link.url) throw new Error("The provider returned no payment page");
    const { data: paymentId, error } = await admin.rpc("create_online_payment_intent", {
      p_invoice_id: invoice.id,
      p_provider: provider,
      p_amount_minor: amountMinor,
      p_provider_order_id: link.id,
      p_idempotency_key: idempotencyKey,
    });
    if (error) {
      // Without a record here the payment could never be matched to the bill.
      await cancelPaymentLink(provider, link.id).catch((e) => console.error("[payments] could not close an unrecorded link", e));
      console.error("[payments] could not record link", error.message);
      return reply("The bill changed in the meantime. Please try again.", 409);
    }
    return NextResponse.json({ paymentId, url: link.url, amountMinor });
  } catch (err) {
    console.error("[payments] create link failed", err);
    return reply("The payment provider didn't respond. Please try again.", 502);
  }
}

/** Cancels a bill's open payment page, for example to take cash instead. */
export async function DELETE(req: Request) {
  const parsed = base.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply("Invalid payment request.", 400);
  const bill = await loadBill(parsed.data.slug, parsed.data.invoiceId);
  if (bill.refused) return bill.refused;
  try {
    for (const p of await openLinks(bill.admin, bill.invoice.id)) {
      if (!(await closeLink(bill.admin, p))) return reply(ALREADY_PAID, 409);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[payments] cancel link failed", err);
    return reply("Could not cancel the payment page. Please try again.", 502);
  }
}
