"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const id = z.uuid();

export async function createReservationAction(
  slug: string,
  branchId: string,
  input: {
    guestName: string;
    guestPhone?: string;
    guestEmail?: string;
    partySize: number;
    startsAt: string;
    endsAt: string;
    tableId?: string | null;
    notes?: string;
  },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "reservations.manage", branchId);
  if (!input.guestName.trim() || input.partySize < 1 || input.partySize > 100) {
    return fail("Enter guest name and valid party size.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("reservations").insert({
    restaurant_id: ctx.restaurant.id,
    branch_id: branchId,
    table_id: input.tableId || null,
    guest_name: input.guestName.trim(),
    guest_phone: input.guestPhone?.trim() || null,
    guest_email: input.guestEmail?.trim() || null,
    party_size: input.partySize,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    status: "confirmed",
    source: "staff",
    notes: input.notes?.trim() || null,
    created_by: ctx.user.id,
  });
  if (error) {
    if (error.message.includes("reservations_no_overlap")) {
      return fail("That table already has an overlapping reservation at this time.");
    }
    return fail("Could not create reservation.");
  }
  refresh();
  return ok(null, "Reservation created.");
}

export async function updateReservationStatusAction(
  slug: string,
  reservationId: string,
  status: "confirmed" | "seated" | "completed" | "cancelled" | "no_show",
): Promise<ActionResult> {
  await requirePermission(slug, "reservations.manage");
  if (!id.safeParse(reservationId).success) return fail("Unknown reservation.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("reservations").update({ status }).eq("id", reservationId);
  if (error) return fail("Could not update reservation.");
  refresh();
  return ok(null, `Reservation marked ${status.replace("_", " ")}.`);
}

export async function createCustomerAction(
  slug: string,
  input: { fullName?: string; phone?: string; email?: string; marketingConsent: boolean; notes?: string },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "customers.manage");
  if (!input.phone?.trim() && !input.email?.trim()) {
    return fail("Provide a phone number or email address.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("customers").insert({
    restaurant_id: ctx.restaurant.id,
    full_name: input.fullName?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    marketing_consent: input.marketingConsent,
    marketing_consent_at: input.marketingConsent ? new Date().toISOString() : null,
    notes: input.notes?.trim() || null,
  });
  if (error) {
    return fail(error.message.includes("unique") ? "A customer with this phone or email already exists." : "Could not add customer.");
  }
  refresh();
  return ok(null, "Customer added.");
}

export async function adjustLoyaltyAction(
  slug: string,
  customerId: string,
  kind: "earn" | "redeem" | "adjust" | "expire",
  points: number,
  note?: string,
): Promise<ActionResult> {
  await requirePermission(slug, "customers.manage");
  if (!id.safeParse(customerId).success || !Number.isInteger(points) || points === 0) {
    return fail("Select a customer and enter non-zero points.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("adjust_loyalty_points", {
    p_customer_id: customerId,
    p_kind: kind,
    p_points: points,
    p_note: note?.trim() || undefined,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not update loyalty points.");
  refresh();
  return ok(null, "Loyalty points updated.");
}

export async function createCouponAction(
  slug: string,
  input: {
    code: string;
    description?: string;
    discountType: "percentage" | "fixed";
    value: number;
    maxDiscountMinor?: number | null;
    minOrderMinor: number;
    usageLimit?: number | null;
  },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "customers.manage");
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
    return fail("Code must be 3–30 characters (A-Z, 0-9, _ or -).");
  }
  if (input.value <= 0 || (input.discountType === "percentage" && input.value > 10000)) {
    return fail("Enter a valid discount value.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("coupons").insert({
    restaurant_id: ctx.restaurant.id,
    code,
    description: input.description?.trim() || null,
    discount_type: input.discountType,
    value: input.value,
    max_discount_minor: input.maxDiscountMinor ?? null,
    min_order_minor: Math.max(0, input.minOrderMinor),
    usage_limit: input.usageLimit ?? null,
    created_by: ctx.user.id,
  });
  if (error) return fail(error.message.includes("unique") ? "A coupon with this code already exists." : "Could not create coupon.");
  refresh();
  return ok(null, `Coupon ${code} created.`);
}

export async function toggleCouponAction(slug: string, couponId: string, isActive: boolean): Promise<ActionResult> {
  await requirePermission(slug, "customers.manage");
  if (!id.safeParse(couponId).success) return fail("Unknown coupon.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("coupons").update({ is_active: isActive }).eq("id", couponId);
  if (error) return fail("Could not update coupon.");
  refresh();
  return ok(null, isActive ? "Coupon activated." : "Coupon paused.");
}

export async function updateLoyaltyConfigAction(
  slug: string,
  input: { enabled: boolean; pointsPer100Minor: number; redeemValueMinor: number; minRedeemPoints: number },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "settings.manage");
  const rate = input.pointsPer100Minor;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100 || Math.round(rate * 100) !== rate * 100) {
    return fail("Points earned must be between 0.01 and 100, with up to 2 decimals.");
  }
  if (!Number.isInteger(input.redeemValueMinor) || input.redeemValueMinor < 1 || input.redeemValueMinor > 100000) {
    return fail("Enter what one point is worth.");
  }
  if (!Number.isInteger(input.minRedeemPoints) || input.minRedeemPoints < 0 || input.minRedeemPoints > 1000000) {
    return fail("Enter a minimum of 0 or more whole points.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_loyalty_config", {
    p_restaurant_id: ctx.restaurant.id,
    p_enabled: input.enabled,
    p_points_per_100_minor: rate,
    p_redeem_value_minor: input.redeemValueMinor,
    p_min_redeem_points: input.minRedeemPoints,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not save the loyalty program.");
  refresh();
  return ok(null, input.enabled ? "Loyalty program saved." : "Loyalty program turned off.");
}

export async function updateWelcomeCreditAction(
  slug: string,
  input: { enabled: boolean; amountMinor: number; minBillMinor: number; expiryDays: number | null },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "settings.manage");
  if (!Number.isInteger(input.amountMinor) || input.amountMinor < 100 || input.amountMinor > 10_000_000) {
    return fail("Enter a credit amount of at least 1.");
  }
  if (!Number.isInteger(input.minBillMinor) || input.minBillMinor < 0 || input.minBillMinor > 100_000_000) {
    return fail("Enter a minimum bill of 0 or more.");
  }
  if (input.expiryDays !== null && (!Number.isInteger(input.expiryDays) || input.expiryDays < 1 || input.expiryDays > 3650)) {
    return fail("Expiry must be between 1 and 3650 days, or never.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_welcome_credit_config", {
    p_restaurant_id: ctx.restaurant.id,
    p_enabled: input.enabled,
    p_amount_minor: input.amountMinor,
    p_min_bill_minor: input.minBillMinor,
    // null = never expires (the generated type marks every argument non-null).
    p_expiry_days: input.expiryDays as number,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not save the welcome credit.");
  refresh();
  return ok(null, input.enabled ? "Welcome credit saved." : "Welcome credit turned off.");
}

export async function updateScratchCardAction(
  slug: string,
  input: { enabled: boolean; pointsPerRound: number; rewardTitle: string; rewardNote: string },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "settings.manage");
  const title = input.rewardTitle.trim();
  const note = input.rewardNote.trim();
  if (!Number.isInteger(input.pointsPerRound) || input.pointsPerRound < 1 || input.pointsPerRound > 100_000) {
    return fail("Points per circle must be a whole number from 1 to 100000.");
  }
  if (input.enabled && title.length < 3) return fail("Describe the reward, e.g. \"Free dessert\".");
  if (title.length > 80) return fail("Keep the reward under 80 characters.");
  if (note.length > 200) return fail("Keep the reward details under 200 characters.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_scratch_card_config", {
    p_restaurant_id: ctx.restaurant.id,
    p_enabled: input.enabled,
    p_points_per_round: input.pointsPerRound,
    p_reward_title: title,
    p_reward_note: note,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not save the scratch card.");
  refresh();
  return ok(null, input.enabled ? "Scratch card saved." : "Scratch card turned off.");
}

const offerSchema = z.object({
  title: z.string().trim().min(3, "Give the offer a title of at least 3 characters.").max(80),
  body: z.string().trim().min(1, "Describe the offer.").max(600),
  couponId: z.uuid().nullable(),
  validUntil: z.iso.datetime({ offset: true }).nullable(),
});

/** Sends an offer to every registered customer's account page. */
export async function sendCustomerOfferAction(
  slug: string,
  input: z.input<typeof offerSchema>,
): Promise<ActionResult<{ recipients: number }>> {
  const ctx = await requirePermission(slug, "customers.manage");
  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the offer.");
  const v = parsed.data;
  if (v.validUntil && new Date(v.validUntil).getTime() <= Date.now()) return fail("The end date must be in the future.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("send_customer_offer", {
    p_restaurant_id: ctx.restaurant.id,
    p_title: v.title,
    p_body: v.body,
    p_coupon_id: v.couponId ?? undefined,
    p_valid_until: v.validUntil ?? undefined,
  });
  if (error || !data) return fail(describeOrderError(error) ?? "Could not send the offer.");
  const recipients = (data as { recipients: number }).recipients;
  refresh();
  return ok({ recipients }, recipients === 1 ? "Offer sent to 1 member." : `Offer sent to ${recipients} members.`);
}
