/**
 * Money helpers. All amounts are integers in the currency's minor unit
 * (paise, cents …). Never use floating point for stored money.
 */

const MINOR_DIGITS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, BHD: 3, KWD: 3, OMR: 3, JOD: 3 };

export function minorUnitDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

export function formatMoney(minor: number | bigint, currency: string, locale = "en-IN"): string {
  const digits = minorUnitDigits(currency);
  const value = Number(minor) / 10 ** digits;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Parses user input like "249.50" into minor units without float drift. */
export function parseMoneyToMinor(input: string, currency: string): number | null {
  const digits = minorUnitDigits(currency);
  const trimmed = input.trim().replace(/,/g, "");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`);
  if (!pattern.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const minor = Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Applies basis points (1% = 100 bps) with banker-free half-up rounding on integers. */
export function applyBps(amountMinor: number, bps: number): number {
  if (!Number.isInteger(amountMinor) || !Number.isInteger(bps)) {
    throw new TypeError("applyBps expects integer minor units and integer basis points");
  }
  const numerator = amountMinor * bps;
  const sign = numerator < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(numerator) + 5000) / 10000);
}

/**
 * Splits a tax-inclusive amount into net + tax for a given rate.
 * net = round(gross * 10000 / (10000 + bps)), tax = gross - net (so they always sum).
 */
export function splitInclusiveTax(grossMinor: number, bps: number): { netMinor: number; taxMinor: number } {
  const netMinor = Math.floor((grossMinor * 10000 + Math.floor((10000 + bps) / 2)) / (10000 + bps));
  return { netMinor, taxMinor: grossMinor - netMinor };
}

/** Distributes an amount across weights with largest-remainder rounding (sum is exact). */
export function allocateMinor(totalMinor: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (totalMinor * w) / weightSum);
  const floored = raw.map(Math.floor);
  let remainder = totalMinor - floored.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floored[i] += 1;
    remainder -= 1;
  }
  return floored;
}

/** Formats minor units for an editable input, e.g. 24950 INR → "249.50" (no grouping, no symbol). */
export function minorToInput(minor: number | bigint, currency: string): string {
  const digits = minorUnitDigits(currency);
  const value = BigInt(minor);
  if (digits === 0) return value.toString();
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const scale = BigInt(10 ** digits);
  const whole = abs / scale;
  const fraction = (abs % scale).toString().padStart(digits, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}
