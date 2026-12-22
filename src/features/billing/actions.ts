"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { PAYMENT_LINK_MINUTES } from "@/lib/payments/link";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const id = z.uuid();

function rpcFailure(error: { message?: string; details?: string | null }, fallback: string): ActionResult<never> {
  const text = describeOrderError(error);
  if (error.message === "invalid_transition") refresh();
  return fail(text ?? fallback);
}

export async function openCashRegisterAction(
  slug: string,
  branchId: string,
  openingFloatMinor: number,
  registerName = "Main",
): Promise<ActionResult<{ id: string }>> {
  await getStaffContext(slug);
  if (!id.safeParse(branchId).success || !Number.isInteger(openingFloatMinor) || openingFloatMinor < 0) {
    return fail("Enter a valid opening float.");
  }
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("open_cash_register", {
    p_branch_id: branchId,
    p_register_name: registerName.trim() || "Main",
    p_opening_float_minor: openingFloatMinor,
  });
  if (error || !data) return rpcFailure(error ?? {}, "Could not open the cash register.");
  refresh();
  return ok({ id: data }, "Cash register opened.");
}

export async function closeCashRegisterAction(
  slug: string,
  cashSessionId: string,
  countedCashMinor: number,
  notes?: string,
): Promise<ActionResult<{ expected_cash_minor: number; variance_minor: number }>> {
  await getStaffContext(slug);
  if (!id.safeParse(cashSessionId).success || !Number.isInteger(countedCashMinor) || countedCashMinor < 0) {
    return fail("Enter a valid counted cash amount.");
  }
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("close_cash_register", {
    p_session_id: cashSessionId,
    p_counted_cash_minor: countedCashMinor,
    p_notes: notes?.trim() || undefined,
  });
  if (error || !data) return rpcFailure(error ?? {}, "Could not close the cash register.");
  refresh();
  return ok(data as { expected_cash_minor: number; variance_minor: number }, "Cash register closed.");
}

export async function createSessionInvoiceAction(
  slug: string,
  sessionId: string,
  billToName?: string,
  billToTaxId?: string,
): Promise<ActionResult<{ id: string }>> {
  await getStaffContext(slug);
  if (!id.safeParse(sessionId).success) return fail("Unknown table session.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_session_invoice", {
    p_session_id: sessionId,
    p_bill_to_name: billToName?.trim() || undefined,
    p_bill_to_tax_id: billToTaxId?.trim() || undefined,
  });
  if (error || !data) return rpcFailure(error ?? {}, "Could not create bill.");
  refresh();
  return ok({ id: data }, "Bill prepared.");
}

export async function createTakeawayPosBillAction(
  slug: string,
  branchId: string,
  items: { menu_item_id: string; variant_id?: string | null; addon_ids?: string[]; quantity: number; special_instructions?: string }[],
  idempotencyKey: string,
  notes?: string,
): Promise<ActionResult<{ orderId: string; invoiceId: string }>> {
  await getStaffContext(slug);
  if (!id.safeParse(branchId).success || items.length === 0) return fail("Add at least one item.");
  const supabase = await getSupabaseServerClient();
  const { data: orderId, error: orderErr } = await supabase.rpc("place_pos_order", {
    p_branch_id: branchId,
    p_items: items,
    p_idempotency_key: idempotencyKey,
    p_notes: notes?.trim() || undefined,
  });
  if (orderErr || !orderId) return rpcFailure(orderErr ?? {}, "Could not place takeaway order.");

  const { data: invoiceId, error: invErr } = await supabase.rpc("create_order_invoice", {
    p_order_id: orderId,
  });
  if (invErr || !invoiceId) return rpcFailure(invErr ?? {}, "Order placed, but could not create bill.");
  refresh();
  return ok({ orderId, invoiceId }, "Takeaway order and bill created.");
}

const addToBillSchema = z.object({
  items: z
    .array(
      z.object({
        menu_item_id: z.uuid(),
        variant_id: z.uuid().nullable().optional(),
        addon_ids: z.array(z.uuid()).max(30).optional(),
        quantity: z.number().int().min(1).max(99),
        instructions: z.string().max(300).optional(),
      }),
    )
    .max(50),
  charges: z
    .array(
      z.object({
        description: z.string().trim().min(1, "Describe the extra charge.").max(120),
        amount_minor: z.number().int().min(1, "Enter an amount above zero.").max(100_000_000),
      }),
    )
    .max(10),
  idempotencyKey: z.string().min(8).max(100),
});

/**
 * Adds counter orders and/or a typed extra charge to a bill. A draft bill gets
 * them directly; an issued bill keeps its number and the additions go on a new
 * draft bill for the same table or customer (returned id).
 */
export async function addToInvoiceAction(
  slug: string,
  invoiceId: string,
  input: z.input<typeof addToBillSchema>,
): Promise<ActionResult<{ invoiceId: string; newBill: boolean }>> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success) return fail("Unknown bill.");
  const parsed = addToBillSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the items and amount.");
  const { items, charges, idempotencyKey } = parsed.data;
  if (items.length === 0 && charges.length === 0) return fail("Add an item or an extra charge.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("add_to_invoice", {
    p_invoice_id: invoiceId,
    p_items: items,
    p_charges: charges,
    p_idempotency_key: idempotencyKey,
  });
  if (error || !data) return rpcFailure(error ?? {}, "Could not add to the bill.");
  refresh();
  const newBill = data !== invoiceId;
  return ok(
    { invoiceId: data, newBill },
    newBill ? "Added on a new bill, because the first bill was already issued." : "Added to the bill.",
  );
}

export async function applyDiscountAction(
  slug: string,
  invoiceId: string,
  input: { discountType: "percentage" | "fixed"; value: number; reason?: string; couponCode?: string },
): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success) return fail("Unknown invoice.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("apply_invoice_discount", {
    p_invoice_id: invoiceId,
    p_discount_type: input.discountType,
    p_value: input.value,
    p_reason: input.reason?.trim() || undefined,
    p_coupon_code: input.couponCode?.trim() || undefined,
  });
  if (error) return rpcFailure(error, "Could not apply discount.");
  refresh();
  return ok(null, "Discount applied.");
}

export async function approveDiscountAction(slug: string, discountId: string): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(discountId).success) return fail("Unknown discount.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("approve_invoice_discount", { p_discount_id: discountId });
  if (error) return rpcFailure(error, "Could not approve discount.");
  refresh();
  return ok(null, "Discount approved.");
}

export async function removeDiscountAction(slug: string, discountId: string): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(discountId).success) return fail("Unknown discount.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("remove_invoice_discount", { p_discount_id: discountId });
  if (error) return rpcFailure(error, "Could not remove discount.");
  refresh();
  return ok(null, "Discount removed.");
}

export async function issueInvoiceAction(slug: string, invoiceId: string): Promise<ActionResult<{ invoiceNumber: string }>> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success) return fail("Unknown invoice.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("issue_invoice", { p_invoice_id: invoiceId });
  if (error || !data) return rpcFailure(error ?? {}, "Could not issue invoice.");
  refresh();
  return ok({ invoiceNumber: data }, `Invoice ${data} issued.`);
}

export async function splitInvoiceAction(slug: string, invoiceId: string, ways: number): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success || ways < 2 || ways > 12) return fail("Split between 2 and 12 ways.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("split_invoice_even", { p_invoice_id: invoiceId, p_ways: ways });
  if (error) return rpcFailure(error, "Could not split bill.");
  refresh();
  return ok(null, `Bill split ${ways} ways.`);
}

export async function voidInvoiceAction(slug: string, invoiceId: string, reason: string): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success || !reason.trim()) return fail("Provide a reason.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("void_invoice", { p_invoice_id: invoiceId, p_reason: reason.trim() });
  if (error) return rpcFailure(error, "Could not void invoice.");
  refresh();
  return ok(null, "Invoice voided.");
}

export async function recordManualPaymentAction(
  slug: string,
  input: {
    invoiceId: string;
    method: "cash" | "card" | "upi" | "other";
    amountMinor: number;
    tipMinor?: number;
    reference?: string;
    cashSessionId?: string | null;
    idempotencyKey: string;
  },
): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(input.invoiceId).success || !Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    return fail("Enter a valid payment amount.");
  }
  const supabase = await getSupabaseServerClient();
  // While the customer can still pay online, taking the money here too could charge them twice.
  const { data: waiting } = await supabase
    .from("payments")
    .select("id")
    .eq("invoice_id", input.invoiceId)
    .eq("method", "online")
    .eq("status", "pending")
    .gte("created_at", new Date(Date.now() - PAYMENT_LINK_MINUTES * 60_000).toISOString())
    .limit(1);
  if (waiting?.length) return fail("An online payment is still open for this bill. Cancel it first, then record this payment.");
  const { error } = await supabase.rpc("record_manual_payment", {
    p_invoice_id: input.invoiceId,
    p_method: input.method,
    p_amount_minor: input.amountMinor,
    p_tip_minor: input.tipMinor ?? 0,
    p_reference: input.reference?.trim() || undefined,
    p_cash_session_id: input.cashSessionId ?? undefined,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) return rpcFailure(error, "Could not record payment.");
  refresh();
  return ok(null, "Payment recorded.");
}

export async function recordRefundAction(
  slug: string,
  paymentId: string,
  amountMinor: number,
  reason: string,
  idempotencyKey: string,
): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(paymentId).success || !Number.isInteger(amountMinor) || amountMinor <= 0 || !reason.trim()) {
    return fail("Enter a valid refund amount and reason.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("record_refund", {
    p_payment_id: paymentId,
    p_amount_minor: amountMinor,
    p_reason: reason.trim(),
    p_idempotency_key: idempotencyKey,
  });
  if (error) return rpcFailure(error, "Could not record refund.");
  refresh();
  return ok(null, "Refund recorded.");
}

export type CustomerMatch = { id: string; full_name: string | null; phone: string | null; email: string | null; loyalty_points: number };

/** Finds up to 8 customers of this restaurant by name, phone or email (for linking to a bill). */
export async function searchCustomersAction(slug: string, query: string): Promise<ActionResult<CustomerMatch[]>> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("customers.view")) return fail("You don't have permission to look up customers.");
  // Keep only characters that are safe inside a PostgREST or() filter.
  const term = query.replace(/[^\p{L}\p{N}@.+\- ]/gu, "").trim().slice(0, 60);
  if (term.length < 2) return ok([]);
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("customers")
    .select("id, full_name, phone, email, loyalty_points")
    .eq("restaurant_id", ctx.restaurant.id)
    .or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,email.ilike.%${term}%`)
    .order("full_name")
    .limit(8);
  if (error) return fail("Could not search customers.");
  return ok(data ?? []);
}

export async function setInvoiceCustomerAction(
  slug: string,
  invoiceId: string,
  customerId: string | null,
): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success || (customerId !== null && !id.safeParse(customerId).success)) {
    return fail("Unknown invoice or customer.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("set_invoice_customer", {
    p_invoice_id: invoiceId,
    // The RPC accepts null to unlink; the generated type marks the argument as required.
    p_customer_id: customerId as string,
  });
  if (error) return rpcFailure(error, "Could not update the bill's customer.");
  refresh();
  return ok(null, customerId ? "Customer linked to the bill." : "Customer removed from the bill.");
}

export async function redeemLoyaltyAction(slug: string, invoiceId: string, points: number): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success) return fail("Unknown invoice.");
  if (!Number.isInteger(points) || points <= 0) return fail("Enter a whole number of points.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("redeem_loyalty_points", { p_invoice_id: invoiceId, p_points: points });
  if (error) return rpcFailure(error, "Could not redeem points.");
  refresh();
  return ok(null, `${points} points redeemed.`);
}
