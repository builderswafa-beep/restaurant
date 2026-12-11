/** restaurant_settings.welcome_credit_config with defaults filled in (same defaults as app.welcome_credit_config). */
export type WelcomeCreditConfig = {
  enabled: boolean;
  amount_minor: number;
  min_bill_minor: number;
  /** Null: never expires. */
  expiry_days: number | null;
};

export function parseWelcomeCreditConfig(raw: unknown): WelcomeCreditConfig {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, fallback: number) => (typeof v === "number" && Number.isInteger(v) ? v : fallback);
  return {
    enabled: c.enabled !== false,
    amount_minor: int(c.amount_minor, 10000),
    min_bill_minor: int(c.min_bill_minor, 0),
    expiry_days: "expiry_days" in c ? (typeof c.expiry_days === "number" ? c.expiry_days : null) : 90,
  };
}
