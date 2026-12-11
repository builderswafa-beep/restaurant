/** Shapes returned by public.customer_restaurant / customer_account / customer_memberships (20261211000200, 000300). */

export type WelcomeCredit = {
  amount_minor: number;
  min_bill_minor: number;
  expiry_days: number | null;
};

export type CustomerRestaurant = {
  id: string;
  slug: string;
  name: string;
  currency: string;
  brand_primary: string;
  logo_path: string | null;
  welcome_credit: WelcomeCredit | null;
  loyalty_enabled: boolean;
};

export type WalletCredit = {
  id: string;
  kind: "welcome";
  amount_minor: number;
  min_bill_minor: number;
  expires_at: string | null;
  status: "available" | "used" | "expired";
  redeemed_amount_minor: number | null;
  redeemed_at: string | null;
  created_at: string;
};

export type CustomerVisit = {
  id: string;
  invoice_number: string | null;
  status: string;
  date: string;
  branch: string;
  subtotal_minor: number;
  discount_minor: number;
  tax_minor: number;
  service_charge_minor: number;
  total_minor: number;
  items: { description: string; quantity: number; total_minor: number }[];
  points_earned: number | null;
};

export type CustomerOffer = {
  id: string;
  title: string;
  body: string;
  coupon_code: string | null;
  valid_until: string | null;
  created_at: string;
};

/** The member's current scratch card (app.scratch_card_state); null while the owner has it off. */
export type ScratchCardState = {
  cycle: number;
  /** Paid bills counting towards this card (0..5). */
  paid_dinings: number;
  scratched_rounds: number[];
  points_per_pill: number;
  reward_title: string | null;
  reward_note: string | null;
  reward_unlocked: boolean;
  rewards_given: number;
};

export type CustomerAccount = {
  customer: {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    birthday: string | null;
    city: string | null;
    birthday_offers: boolean;
    signed_in_with: "phone" | "email";
    loyalty_points: number;
    marketing_consent: boolean;
    member_since: string;
  };
  loyalty: {
    enabled: boolean;
    points_per_100_minor: number;
    redeem_value_minor: number;
    min_redeem_points: number;
  };
  scratch_card: ScratchCardState | null;
  wallet: WalletCredit[];
  visits: CustomerVisit[];
  points_history: { kind: string; points: number; note: string | null; created_at: string }[];
  offers: CustomerOffer[];
};

export type CustomerMembership = {
  slug: string;
  name: string;
  currency: string;
  brand_primary: string;
  logo_path: string | null;
  full_name: string | null;
  loyalty_points: number;
  loyalty_enabled: boolean;
  wallet_minor: number;
  offers: number;
  last_seen_at: string;
};
