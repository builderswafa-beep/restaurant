"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { normalizePhone } from "@/features/customer-account/phone";

const id = z.uuid();

export type CustomerDetail = {
  customer: {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    birthday: string | null;
    city: string | null;
    tier: string;
    notes: string | null;
    loyalty_points: number;
    marketing_consent: boolean;
    birthday_offers_consent: boolean;
    user_id: string | null;
    first_seen_at: string;
    last_seen_at: string;
  };
  points: { id: string; kind: string; points: number; note: string | null; created_at: string }[];
  /** Empty when the viewer can't see billing. */
  wallet: { id: string; amount_minor: number; min_bill_minor: number; expires_at: string | null; redeemed_amount_minor: number | null; redeemed_at: string | null; created_at: string }[];
  bills: { id: string; invoice_number: string | null; status: string; total_minor: number; date: string }[];
  /** Scratch card progress: the current card, and rewards unlocked or given. */
  scratch: {
    cycle: number;
    scratched: number;
    pending: { title: string; unlocked_at: string } | null;
    given: { title: string; given_at: string }[];
  };
  /** Totals over paid bills (only when the viewer can see billing). */
  visits: number;
  spentMinor: number;
};

/** Everything the staff detail panel shows for one customer; RLS decides what each part returns. */
export async function customerDetailAction(slug: string, customerId: string): Promise<ActionResult<CustomerDetail>> {
  const ctx = await requirePermission(slug, "customers.view");
  if (!id.safeParse(customerId).success) return fail("Unknown customer.");
  const supabase = await getSupabaseServerClient();
  const [cust, points, wallet, bills, rounds, rewards] = await Promise.all([
    supabase
      .from("customers")
      .select("id, full_name, phone, email, birthday, city, tier, notes, loyalty_points, marketing_consent, birthday_offers_consent, user_id, first_seen_at, last_seen_at")
      .eq("id", customerId)
      .eq("restaurant_id", ctx.restaurant.id)
      .maybeSingle(),
    supabase
      .from("loyalty_transactions")
      .select("id, kind, points, note, created_at")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("customer_wallet_credits")
      .select("id, amount_minor, min_bill_minor, expires_at, redeemed_amount_minor, redeemed_at, created_at")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false }),
    supabase
      .from("invoices")
      .select("id, invoice_number, status, total_minor, issued_at, created_at")
      .eq("customer_id", customerId)
      .neq("status", "draft")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("loyalty_scratch_rounds").select("cycle, round").eq("customer_id", customerId),
    supabase
      .from("loyalty_scratch_rewards")
      .select("cycle, reward_title, unlocked_at, given_at")
      .eq("customer_id", customerId)
      .order("cycle", { ascending: false }),
  ]);
  if (!cust.data) return fail("Customer not found.");
  const allBills = (bills.data ?? []).map((b) => ({
    id: b.id,
    invoice_number: b.invoice_number,
    status: b.status,
    total_minor: Number(b.total_minor),
    date: b.issued_at ?? b.created_at,
  }));
  const paid = allBills.filter((b) => b.status === "paid");
  const given = (rewards.data ?? []).filter((r) => r.given_at);
  const pending = (rewards.data ?? []).find((r) => !r.given_at) ?? null;
  const cycle = given.length + 1;
  return ok({
    customer: cust.data as CustomerDetail["customer"],
    points: points.data ?? [],
    wallet: (wallet.data ?? []).map((w) => ({
      ...w,
      amount_minor: Number(w.amount_minor),
      min_bill_minor: Number(w.min_bill_minor),
      redeemed_amount_minor: w.redeemed_amount_minor === null ? null : Number(w.redeemed_amount_minor),
    })),
    bills: allBills.slice(0, 20),
    scratch: {
      cycle,
      scratched: (rounds.data ?? []).filter((r) => r.cycle === cycle).length,
      pending: pending ? { title: pending.reward_title, unlocked_at: pending.unlocked_at } : null,
      given: given.map((r) => ({ title: r.reward_title, given_at: r.given_at as string })),
    },
    visits: paid.length,
    spentMinor: paid.reduce((s, b) => s + b.total_minor, 0),
  });
}

const updateSchema = z.object({
  fullName: z.string().trim().max(120),
  phone: z.string().trim().max(20),
  email: z.string().trim().max(254),
  birthday: z.union([z.literal(""), z.iso.date()]),
  city: z.string().trim().max(80),
  tier: z.string().trim().min(1).max(30),
  notes: z.string().trim().max(1000),
  marketingConsent: z.boolean(),
  birthdayOffers: z.boolean(),
});

export async function updateCustomerAction(
  slug: string,
  customerId: string,
  input: z.input<typeof updateSchema>,
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "customers.manage");
  const parsed = updateSchema.safeParse(input);
  if (!id.safeParse(customerId).success || !parsed.success) return fail("Please check the details.");
  const v = parsed.data;
  const phone = v.phone ? normalizePhone(v.phone) : null;
  if (v.phone && !phone) return fail("Enter a valid phone number, e.g. +919876543210.");
  const email = v.email.toLowerCase() || null;
  if (email && !z.email().safeParse(email).success) return fail("Enter a valid email address.");
  if (v.birthday && v.birthday > new Date().toISOString().slice(0, 10)) return fail("The date of birth can't be in the future.");

  const supabase = await getSupabaseServerClient();
  const { data: before } = await supabase
    .from("customers")
    .select("user_id, marketing_consent")
    .eq("id", customerId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!before) return fail("Customer not found.");
  if (!phone && !email && !before.user_id) return fail("Keep a phone number or email so you can reach this customer.");

  const { error } = await supabase
    .from("customers")
    .update({
      full_name: v.fullName || null,
      phone,
      email,
      birthday: v.birthday || null,
      city: v.city || null,
      tier: v.tier,
      notes: v.notes || null,
      marketing_consent: v.marketingConsent,
      ...(v.marketingConsent !== before.marketing_consent ? { marketing_consent_at: v.marketingConsent ? new Date().toISOString() : null } : {}),
      birthday_offers_consent: v.birthdayOffers,
    })
    .eq("id", customerId)
    .eq("restaurant_id", ctx.restaurant.id);
  if (error) {
    if (error.code === "23505") return fail("Another customer already has this phone number or email.");
    return fail("Could not save the customer.");
  }
  refresh();
  return ok(null, "Customer updated.");
}

/** Add or take away points with a reason; the ledger keeps who did it and when. */
export async function changeCustomerPointsAction(
  slug: string,
  customerId: string,
  points: number,
  note: string,
): Promise<ActionResult> {
  await requirePermission(slug, "customers.manage");
  if (!id.safeParse(customerId).success || !Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000) {
    return fail("Enter a whole number of points, not zero.");
  }
  if (note.trim().length < 3) return fail("Add a short reason, e.g. \"Birthday bonus\".");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("adjust_loyalty_points", {
    p_customer_id: customerId,
    p_kind: "adjust",
    p_points: points,
    p_note: note.trim().slice(0, 200),
  });
  if (error) {
    if (error.message === "insufficient_points") return fail("They don't have that many points to take away.");
    return fail(describeOrderError(error) ?? "Could not change the points.");
  }
  refresh();
  return ok(null, points > 0 ? `Added ${points} points.` : `Took away ${-points} points.`);
}

/** Staff hand over the scratch-card reward a customer has unlocked; their next card starts. */
export async function giveScratchRewardAction(slug: string, customerId: string): Promise<ActionResult> {
  await requirePermission(slug, "customers.manage");
  if (!id.safeParse(customerId).success) return fail("Unknown customer.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("give_scratch_reward", { p_customer_id: customerId });
  if (error) return fail(describeOrderError(error) ?? "Could not mark the reward as given.");
  refresh();
  return ok(null, "Reward marked as given. A new card has started.");
}
