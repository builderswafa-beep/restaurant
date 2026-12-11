/** restaurant_settings.scratch_card_config with defaults filled in (same defaults as app.scratch_card_config). */
export type ScratchCardConfig = {
  enabled: boolean;
  points_per_round: number;
  reward_title: string | null;
  reward_note: string | null;
};

export function parseScratchCardConfig(raw: unknown): ScratchCardConfig {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  return {
    enabled: c.enabled === true,
    points_per_round: typeof c.points_per_round === "number" && Number.isInteger(c.points_per_round) ? c.points_per_round : 100,
    reward_title: str(c.reward_title),
    reward_note: str(c.reward_note),
  };
}
