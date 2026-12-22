/**
 * User-facing text for the stable error codes raised by the ordering RPCs
 * (supabase/migrations/20261207000200_ordering.sql). Item-level messages
 * start lower-case and are prefixed with the item name from DETAIL.
 */
export const ORDER_ERROR_TEXT: Record<string, string> = {
  forbidden: "You don't have permission to do that.",
  invalid_transition: "This changed in the meantime. The screen has been refreshed.",
  reason_required: "Please give a reason (up to 200 characters).",
  orders_in_progress: "This table still has orders being prepared or waiting to be served.",
  table_disabled: "This table is disabled. Enable it on the Tables page first.",
  invalid_party_size: "Enter a party size between 1 and 100.",
  qr_invalid: "This QR code isn't valid any more. Please ask your server for help.",
  table_unavailable: "This table isn't taking orders right now.",
  session_not_open: "Please ask your server to open your table, then enter the PIN they give you.",
  session_invalid: "This table session no longer exists.",
  session_closing: "This table is being closed.",
  invalid_pin: "That PIN isn't right. Please check with your server.",
  guest_invalid: "Your session has ended. Scan the QR code on your table again.",
  guest_pending: "Your server needs to approve this phone before you can order.",
  branch_closed: "The kitchen is closed right now.",
  item_unavailable: "An item is no longer on the menu. Please remove it and try again.",
  item_sold_out: "is sold out. Please remove it and try again.",
  invalid_quantity: "has an invalid quantity.",
  invalid_variant: "needs a size to be chosen again.",
  invalid_options: "needs its options to be chosen again.",
  option_unavailable: "has an option that is no longer available.",
  bill_request_disabled: "Please ask your server for the bill.",
  feedback_unavailable: "Reviews open once your bill is paid.",
  payment_report_unavailable: "This order doesn't need a payment from this phone.",
  idempotency_conflict: "Please try again.",
  invalid_request: "Something in the request wasn't valid. Please try again.",
  unpaid_bill: "Settle the table's bill in POS and Billing before closing the table.",
  nothing_to_bill: "There are no unbilled items for this table.",
  unapproved_discount: "A discount on this bill needs manager approval before issuing.",
  overpayment: "Payment amount exceeds the remaining balance due.",
  cash_register_closed: "The selected cash register is no longer open.",
  cash_register_required: "Open the cash register first, so this cash is counted in the drawer.",
  register_already_open: "A cash register with this name is already open for the branch.",
  coupon_invalid: "This coupon code is not valid or is inactive.",
  coupon_expired: "This coupon code has expired or is not active yet.",
  coupon_limit_reached: "This coupon has reached its usage limit.",
  coupon_min_order: "The bill does not meet the minimum order amount for this coupon.",
  customer_required: "This coupon requires a customer to be linked to the bill.",
  insufficient_points: "Customer does not have enough loyalty points.",
  coupon_already_applied: "This coupon is already on the bill.",
  customer_not_linked: "Link a customer to the bill first.",
  loyalty_disabled: "The loyalty program is turned off. Turn it on on the Loyalty page.",
  loyalty_min_points: "That is fewer points than the minimum that can be redeemed.",
  loyalty_already_applied: "Points have already been redeemed on this bill. Remove that discount to change it.",
  loyalty_exceeds_bill: "Those points are worth more than what is left on the bill.",
  loyalty_applied: "Points were redeemed on this bill. Remove that discount before changing the customer.",
  wallet_credit_invalid: "That credit doesn't belong to this bill's customer.",
  wallet_credit_used: "That credit has already been used.",
  wallet_credit_expired: "That credit has expired.",
  wallet_credit_same_visit: "The welcome credit can be used from the customer's next visit, not on the visit it was earned.",
  wallet_already_applied: "A wallet credit is already on this bill.",
  wallet_min_bill: "The bill is below the minimum for this credit.",
  wallet_exceeds_bill: "Nothing is left on the bill to take the credit off.",
  wallet_applied: "A wallet credit is on this bill. Remove that discount before changing the customer.",
  phone_required: "Sign in with your phone number first.",
  pill_locked: "Pay for another visit to unlock this circle.",
  scratch_card_off: "The scratch card isn't switched on.",
  reward_not_ready: "This customer has no reward waiting to be given.",
};

export function describeOrderError(error: { message?: string; details?: string | null } | null | undefined): string | null {
  const text = error?.message ? ORDER_ERROR_TEXT[error.message] : undefined;
  if (!text) return null;
  if (/^[a-z]/.test(text)) return `${error?.details || "An item"} ${text}`;
  return text;
}
