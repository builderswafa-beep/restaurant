import "server-only";
import { parseLoyaltyConfig } from "./loyalty-config";
import { parseScratchCardConfig } from "@/features/customer-account/scratch-config";
import { parseWelcomeCreditConfig } from "@/features/customer-account/welcome-config";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ReservationRow = {
  id: string;
  table_id: string | null;
  table_label: string | null;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  party_size: number;
  starts_at: string;
  ends_at: string;
  status: "waitlisted" | "pending" | "confirmed" | "seated" | "completed" | "cancelled" | "no_show";
  source: string;
  notes: string | null;
};

export type CustomerRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  loyalty_points: number;
  tier: string;
  marketing_consent: boolean;
  notes: string | null;
  last_seen_at: string;
  /** Set when the customer signed up with their phone (has a customer account). */
  user_id: string | null;
};

export type SentOfferRow = {
  id: string;
  title: string;
  body: string;
  coupon_code: string | null;
  valid_until: string | null;
  recipients_count: number;
  created_at: string;
};

export type LoyaltyTxRow = {
  id: string;
  customer_id: string;
  customer_name: string | null;
  kind: "earn" | "redeem" | "adjust" | "expire";
  points: number;
  note: string | null;
  created_at: string;
};

export type CouponRow = {
  id: string;
  code: string;
  description: string | null;
  discount_type: "percentage" | "fixed";
  value: number;
  max_discount_minor: number | null;
  min_order_minor: number;
  starts_at: string | null;
  ends_at: string | null;
  usage_limit: number | null;
  used_count: number;
  is_active: boolean;
};

export async function loadReservationsData(branchId: string) {
  const supabase = await getSupabaseServerClient();
  const [{ data: reservations }, { data: tables }] = await Promise.all([
    supabase
      .from("reservations")
      .select("id, table_id, guest_name, guest_phone, guest_email, party_size, starts_at, ends_at, status, source, notes, restaurant_tables(label)")
      .eq("branch_id", branchId)
      .order("starts_at", { ascending: true })
      .limit(100),
    supabase
      .from("restaurant_tables")
      .select("id, label, capacity")
      .eq("branch_id", branchId)
      .eq("is_enabled", true)
      .order("sort_order"),
  ]);

  const mapped: ReservationRow[] = (reservations ?? []).map((r) => {
    const tbl = r.restaurant_tables as unknown as { label: string } | null;
    return {
      id: r.id,
      table_id: r.table_id,
      table_label: tbl?.label ?? null,
      guest_name: r.guest_name,
      guest_phone: r.guest_phone,
      guest_email: r.guest_email,
      party_size: r.party_size,
      starts_at: r.starts_at,
      ends_at: r.ends_at,
      status: r.status,
      source: r.source,
      notes: r.notes,
    };
  });

  return { reservations: mapped, tables: tables ?? [] };
}

export async function loadCustomersData(restaurantId: string) {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("customers")
    .select("id, full_name, phone, email, loyalty_points, tier, marketing_consent, notes, last_seen_at, user_id")
    .eq("restaurant_id", restaurantId)
    .order("last_seen_at", { ascending: false })
    .limit(200);
  return (data ?? []) as CustomerRow[];
}

export async function loadLoyaltyData(restaurantId: string) {
  const supabase = await getSupabaseServerClient();
  const [{ data: customers }, { data: transactions }, { data: settings }] = await Promise.all([
    supabase
      .from("customers")
      .select("id, full_name, phone, email, loyalty_points, tier, marketing_consent, notes, last_seen_at, user_id")
      .eq("restaurant_id", restaurantId)
      .order("loyalty_points", { ascending: false })
      .limit(100),
    supabase
      .from("loyalty_transactions")
      .select("id, customer_id, kind, points, note, created_at, customers!inner(full_name, phone)")
      .eq("restaurant_id", restaurantId)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("restaurant_settings")
      .select("loyalty_config, welcome_credit_config, scratch_card_config")
      .eq("restaurant_id", restaurantId)
      .maybeSingle(),
  ]);

  const mappedTx: LoyaltyTxRow[] = (transactions ?? []).map((t) => {
    const c = t.customers as unknown as { full_name: string | null; phone: string | null };
    return {
      id: t.id,
      customer_id: t.customer_id,
      customer_name: c.full_name ?? c.phone ?? "Guest",
      kind: t.kind,
      points: t.points,
      note: t.note,
      created_at: t.created_at,
    };
  });

  return {
    customers: (customers ?? []) as CustomerRow[],
    transactions: mappedTx,
    config: parseLoyaltyConfig(settings?.loyalty_config),
    welcome: parseWelcomeCreditConfig(settings?.welcome_credit_config),
    scratch: parseScratchCardConfig(settings?.scratch_card_config),
  };
}

/** Offers sent to registered customers, and the coupons an offer can carry. */
export async function loadOffersData(restaurantId: string) {
  const supabase = await getSupabaseServerClient();
  const [{ data: offers }, { data: coupons }, { count: members }] = await Promise.all([
    supabase
      .from("customer_offers")
      .select("id, title, body, coupon_id, valid_until, recipients_count, created_at")
      .eq("restaurant_id", restaurantId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("coupons")
      .select("id, code, ends_at")
      .eq("restaurant_id", restaurantId)
      .eq("is_active", true)
      .order("code"),
    supabase
      .from("customers")
      .select("id", { count: "exact", head: true })
      .eq("restaurant_id", restaurantId)
      .not("user_id", "is", null),
  ]);
  const now = Date.now();
  const codes = new Map((coupons ?? []).map((c) => [c.id, c.code]));
  return {
    members: members ?? 0,
    offers: (offers ?? []).map((o) => ({
      id: o.id,
      title: o.title,
      body: o.body,
      coupon_code: o.coupon_id ? (codes.get(o.coupon_id) ?? null) : null,
      valid_until: o.valid_until,
      recipients_count: o.recipients_count,
      created_at: o.created_at,
    })) as SentOfferRow[],
    coupons: (coupons ?? []).filter((c) => !c.ends_at || new Date(c.ends_at).getTime() > now).map((c) => ({ id: c.id, code: c.code })),
  };
}

export async function loadCouponsData(restaurantId: string) {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("coupons")
    .select("id, code, description, discount_type, value, max_discount_minor, min_order_minor, starts_at, ends_at, usage_limit, used_count, is_active")
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false });

  return (data ?? []).map((c) => ({
    ...c,
    max_discount_minor: c.max_discount_minor != null ? Number(c.max_discount_minor) : null,
    min_order_minor: Number(c.min_order_minor),
  })) as CouponRow[];
}
