export type StaffNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  branchId: string | null;
  createdAt: string;
  read: boolean;
};

/** Dashboard section that handles each kind of alert. */
export function notificationHref(slug: string, type: string): string {
  const base = `/dashboard/${slug}`;
  // Live Orders shows the order's payment badge (pending / says paid).
  if (type === "order.new" || type === "payment.pending" || type === "payment.claimed") return `${base}/orders`;
  if (type === "order.ready" || type === "guest.pending" || type.startsWith("service.")) return `${base}/waiters`;
  if (type === "payment.received") return `${base}/payments`;
  if (type === "stock.low") return `${base}/inventory`;
  return `${base}/notifications`;
}

/** Alerts that need someone to act now: these play a sound and stay on screen longer. */
export function isUrgent(type: string): boolean {
  return type === "order.new" || type === "order.ready" || type === "payment.pending" || type === "guest.pending" || type.startsWith("service.");
}

export const SOUND_KEY = "dineos:alert-sound";
