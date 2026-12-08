/** A UPI ID (VPA): name@bank. Same rule as restaurant_settings.upi_vpa. */
export const UPI_VPA_PATTERN = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;

/**
 * UPI deep link (NPCI "upi://pay") that opens any UPI app with the payee, amount
 * and note filled in. Amount is INR minor units (paise). Values are percent-encoded
 * (not "+" for spaces, which some UPI apps show literally); "@" stays literal
 * because some apps do not decode it in the payee ID.
 */
export function upiPayLink({
  vpa,
  payee,
  amountMinor,
  note,
}: {
  vpa: string;
  payee: string;
  amountMinor: number;
  note?: string;
}): string {
  if (!UPI_VPA_PATTERN.test(vpa)) throw new Error("Invalid UPI ID");
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new Error("Invalid amount");
  const params: [string, string][] = [
    ["pa", vpa],
    ["pn", payee.slice(0, 50)],
    ["am", (amountMinor / 100).toFixed(2)],
    ["cu", "INR"],
  ];
  if (note) params.push(["tn", note.slice(0, 50)]);
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`).join("&")}`;
}
