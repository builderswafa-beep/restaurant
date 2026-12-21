import { Bike } from "lucide-react";
import { cn } from "@/lib/utils";

export type DeliveryChannel = "swiggy" | "zomato";

export function isDeliveryChannel(source: string | null | undefined): source is DeliveryChannel {
  return source === "swiggy" || source === "zomato";
}

export const CHANNEL_LABEL: Record<DeliveryChannel, string> = { swiggy: "Swiggy", zomato: "Zomato" };

const STYLE: Record<DeliveryChannel, string> = {
  swiggy: "bg-[#fc8019] text-white",
  zomato: "bg-[#e23744] text-white",
};

/** Marks an order or bill that came from Swiggy or Zomato (through UrbanPiper). */
export function ChannelBadge({ channel, orderId, className }: { channel: DeliveryChannel; orderId?: string | null; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap", STYLE[channel], className)}
      title={orderId ? `${CHANNEL_LABEL[channel]} order ${orderId}` : `${CHANNEL_LABEL[channel]} order`}
    >
      <Bike className="size-3" aria-hidden />
      {CHANNEL_LABEL[channel]}
      {orderId && <span className="font-normal opacity-90">#{orderId}</span>}
    </span>
  );
}

/** Platform state worth flagging to staff (e.g. Zomato customer asked to cancel). */
export function externalStateNote(state: string | null | undefined): string | null {
  switch (state) {
    case "customer_cancelled":
      return "Customer asked to cancel. Cancel the order to accept, or keep preparing.";
    case "Dispatched":
      return "Picked up by the rider.";
    case "Completed":
      return "Delivered.";
    default:
      return null;
  }
}
