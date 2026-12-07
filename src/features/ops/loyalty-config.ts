/** restaurant_settings.loyalty_config with defaults filled in (same defaults as app.loyalty_config). */
export type LoyaltyConfig = {
  enabled: boolean;
  /** Points earned per 100 minor units paid (e.g. 1 = one point per ₹1). Up to 2 decimals. */
  points_per_100_minor: number;
  /** Value of one point in minor units when redeemed. */
  redeem_value_minor: number;
  /** Fewest points that can be redeemed on one bill. */
  min_redeem_points: number;
};

export function parseLoyaltyConfig(raw: unknown): LoyaltyConfig {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? NaN) || fallback);
  return {
    enabled: c.enabled === true,
    points_per_100_minor: num(c.points_per_100_minor, 1),
    redeem_value_minor: num(c.redeem_value_minor, 100),
    min_redeem_points: Math.max(0, Math.trunc(num(c.min_redeem_points, 0))),
  };
}

/** Points a paid bill of `totalMinor` earns (matches app.invoice_loyalty_sync). */
export function pointsEarned(config: LoyaltyConfig, totalMinor: number): number {
  if (!config.enabled) return 0;
  return Math.floor((totalMinor * config.points_per_100_minor) / 100 + 1e-9);
}
