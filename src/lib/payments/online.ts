import "server-only";
import {
  cancelRazorpayLink, createRazorpayLink, getRazorpayLink, isRazorpayConfigured, isRazorpayWebhookConfigured,
} from "./razorpay";
import { cancelStripeLink, createStripeLink, getStripeLink, isStripeConfigured, isStripeWebhookConfigured } from "./stripe";
import type { NewPaymentLink, PaymentLink } from "./link";

export type OnlineProvider = "razorpay" | "stripe";

/**
 * A provider is usable only with its webhook secret too: the webhook is what marks
 * a bill as paid, so without it the customer would pay and the bill would stay open.
 */
export function isOnlineProviderReady(provider: OnlineProvider): boolean {
  return provider === "razorpay"
    ? isRazorpayConfigured() && isRazorpayWebhookConfigured()
    : isStripeConfigured() && isStripeWebhookConfigured();
}

export const createPaymentLink = (provider: OnlineProvider, input: NewPaymentLink): Promise<PaymentLink> =>
  provider === "razorpay" ? createRazorpayLink(input) : createStripeLink(input);

export const getPaymentLink = (provider: OnlineProvider, id: string): Promise<PaymentLink> =>
  provider === "razorpay" ? getRazorpayLink(id) : getStripeLink(id);

export const cancelPaymentLink = (provider: OnlineProvider, id: string): Promise<void> =>
  provider === "razorpay" ? cancelRazorpayLink(id) : cancelStripeLink(id);
