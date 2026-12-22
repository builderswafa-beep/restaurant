/** Payment states in which money was received (a refund may have followed). */
export const RECEIVED_STATUSES = ["succeeded", "partially_refunded", "refunded"] as const;

type WithRefunds = { amount_minor: number; refunds?: { amount_minor: number; status: string }[] | null };

/** What was refunded on a payment so far. */
export function refundedOf(p: WithRefunds): number {
  return (p.refunds ?? []).filter((r) => r.status === "succeeded").reduce((s, r) => s + Number(r.amount_minor), 0);
}

/** What the restaurant kept from a payment after its refunds. */
export function netOf(p: WithRefunds): number {
  return Number(p.amount_minor) - refundedOf(p);
}
