/** Links stay open this long. Stripe's minimum is 30 minutes and Razorpay's is 15. */
export const PAYMENT_LINK_MINUTES = 31;

export type NewPaymentLink = {
  amountMinor: number;
  currency: string;
  /** What the customer sees they are paying for. */
  description: string;
  /** Unique per attempt (at most 40 characters), so a retry can't create a second link. */
  reference: string;
  expiresAt: Date;
  returnUrl: string;
  metadata: Record<string, string>;
};

export type PaymentLink = { id: string; url: string | null; state: "open" | "paid" | "closed" };

/** A signed provider event, reduced to what the database needs. */
export type PaymentEvent = {
  status: "succeeded" | "failed" | "cancelled";
  orderId: string | null;
  paymentId: string | null;
  amountMinor: number | null;
  failureReason?: string;
};
