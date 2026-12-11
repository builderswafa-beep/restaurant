/**
 * Turns what a guest typed into an E.164 number. A 10-digit Indian mobile
 * number (starting 6–9) gets +91; anything else must include its country code.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+") && /^[6-9][0-9]{9}$/.test(digits)) return `+91${digits}`;
  if (!trimmed.startsWith("+") && /^0[6-9][0-9]{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (trimmed.startsWith("+") && /^[1-9][0-9]{7,14}$/.test(digits)) return `+${digits}`;
  return null;
}

/** "+919876543210" → "+91 98765 43210" for display; other countries are left as they are. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (/^91[0-9]{10}$/.test(digits)) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  return phone.startsWith("+") ? phone : `+${digits}`;
}
