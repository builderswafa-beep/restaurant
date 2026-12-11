"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const id = z.uuid();

export type WalletCreditForBill = {
  id: string;
  amount_minor: number;
  min_bill_minor: number;
  expires_at: string | null;
  earned_invoice_id: string | null;
  earned_session_id: string | null;
};

/** A linked customer's unused, unexpired wallet credits (RLS: billing.view). */
export async function walletCreditsAction(slug: string, customerId: string): Promise<ActionResult<WalletCreditForBill[]>> {
  const ctx = await getStaffContext(slug);
  if (!id.safeParse(customerId).success) return fail("Unknown customer.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("customer_wallet_credits")
    .select("id, amount_minor, min_bill_minor, expires_at, earned_invoice_id, earned_session_id")
    .eq("restaurant_id", ctx.restaurant.id)
    .eq("customer_id", customerId)
    .is("redeemed_at", null)
    .order("created_at");
  if (error) return fail("Could not load the customer's wallet.");
  const now = Date.now();
  return ok(
    (data ?? [])
      .filter((c) => !c.expires_at || new Date(c.expires_at).getTime() > now)
      .map((c) => ({ ...c, amount_minor: Number(c.amount_minor), min_bill_minor: Number(c.min_bill_minor) })),
  );
}

/** Takes a wallet credit off a draft bill; the database checks every rule. */
export async function applyWalletCreditAction(slug: string, invoiceId: string, creditId: string): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(invoiceId).success || !id.safeParse(creditId).success) return fail("Unknown credit.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("apply_wallet_credit", { p_invoice_id: invoiceId, p_credit_id: creditId });
  if (error) {
    if (error.message === "invalid_transition") refresh();
    return fail(describeOrderError(error) ?? "Could not apply the credit.");
  }
  refresh();
  return ok(null, "Welcome credit applied.");
}
