import { z } from "zod";

/** A six-digit code from an authenticator app; people often type the space the app shows. */
export const twoStepCodeSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^[0-9]{6}$/, "Enter the 6-digit code from your app"));

export const deviceNameSchema = z.string().trim().min(2, "Give this device a name").max(40, "Use at most 40 characters");

/** One main device plus backups. */
export const MAX_TWO_STEP_DEVICES = 3;

export type TwoStepDevice = { id: string; name: string; addedAt: string };

type FactorLike = { id: string; factor_type: string; status: string; friendly_name?: string; created_at: string };

/** The authenticator devices that finished setup, oldest first. */
export function verifiedDevices(factors: readonly FactorLike[] | null | undefined): TwoStepDevice[] {
  return (factors ?? [])
    .filter((f) => f.factor_type === "totp" && f.status === "verified")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((f) => ({ id: f.id, name: f.friendly_name || "Authenticator app", addedAt: f.created_at }));
}

export const twoStepPath = (next?: string) => (next ? `/two-step?next=${encodeURIComponent(next)}` : "/two-step");
