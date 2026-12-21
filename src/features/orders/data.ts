import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

type OrderStatus = Database["public"]["Enums"]["order_status"];
type ItemStatus = Database["public"]["Enums"]["order_item_status"];

export type LiveOrderItem = {
  id: string;
  name: string;
  variant: string | null;
  quantity: number;
  status: ItemStatus;
  stationId: string | null;
  instructions: string | null;
  options: string[];
  lineTotalMinor: number;
};
export type LiveOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  source: Database["public"]["Enums"]["order_source"];
  tableId: string | null;
  tableLabel: string | null;
  sessionId: string | null;
  notes: string | null;
  placedAt: string;
  estimatedReadyAt: string | null;
  totalMinor: number;
  rejectionReason: string | null;
  /** What the guest said at order time (QR orders only); staff still collect the payment. */
  guestPayment: { timing: "now" | "later"; method: string; status?: "pending" | "claimed" | null } | null;
  /** Swiggy / Zomato orders (via UrbanPiper): platform ids and its own totals. */
  delivery: DeliveryInfo | null;
  items: LiveOrderItem[];
};
export type DeliveryInfo = {
  channelOrderId: string | null;
  externalState: string;
  platformTotalMinor: number | null;
  paymentOption: string | null;
  customerName: string | null;
};

export const ACTIVE_ORDER_STATUSES: OrderStatus[] = ["placed", "accepted", "preparing", "partially_ready", "ready"];

/**
 * Today's orders for a branch (RLS: orders.view). Active orders of any date are
 * included so nothing placed before midnight disappears from the board.
 */
export async function loadBranchOrders(restaurantId: string, branchId: string, opts: { includeDoneHours?: number } = {}): Promise<LiveOrder[]> {
  const supabase = await getSupabaseServerClient();
  const since = opts.includeDoneHours ? new Date(Date.now() - opts.includeDoneHours * 3600_000).toISOString() : null;
  let query = supabase
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("restaurant_id", restaurantId)
    .eq("branch_id", branchId)
    .order("placed_at", { ascending: true })
    .limit(300);
  query = since
    ? query.or(`status.in.(${ACTIVE_ORDER_STATUSES.join(",")}),placed_at.gte.${since}`)
    : query.in("status", ACTIVE_ORDER_STATUSES);
  const { data: orders } = await query;
  return hydrate(orders ?? []);
}

const payStatus = (s: string | null) => (s === "pending" || s === "claimed" ? s : null);

const ORDER_COLUMNS = "id, order_number, status, source, table_id, table_session_id, notes, placed_at, estimated_ready_at, total_minor, rejection_reason, guest_pay_timing, guest_pay_method, guest_pay_status";
type OrderRow = Pick<
  Database["public"]["Tables"]["orders"]["Row"],
  "id" | "order_number" | "status" | "source" | "table_id" | "table_session_id" | "notes" | "placed_at" | "estimated_ready_at" | "total_minor" | "rejection_reason" | "guest_pay_timing" | "guest_pay_method" | "guest_pay_status"
>;

async function hydrate(list: OrderRow[]): Promise<LiveOrder[]> {
  if (list.length === 0) return [];
  const supabase = await getSupabaseServerClient();

  const orderIds = list.map((o) => o.id);
  const tableIds = [...new Set(list.flatMap((o) => (o.table_id ? [o.table_id] : [])))];
  const deliveryIds = list.filter((o) => o.source === "swiggy" || o.source === "zomato").map((o) => o.id);
  const [items, tables, deliveries] = await Promise.all([
    supabase
      .from("order_items")
      .select("id, order_id, name_snapshot, variant_name_snapshot, quantity, status, station_id, special_instructions, line_total_minor")
      .in("order_id", orderIds)
      .order("created_at"),
    tableIds.length ? supabase.from("restaurant_tables").select("id, label").in("id", tableIds) : { data: [] },
    deliveryIds.length
      ? supabase
          .from("delivery_orders")
          .select("order_id, channel_order_id, external_state, platform_total_minor, payment_option, customer_name")
          .in("order_id", deliveryIds)
      : { data: [] },
  ]);
  const deliveryByOrder = new Map((deliveries.data ?? []).map((d) => [d.order_id, d]));
  const itemIds = (items.data ?? []).map((i) => i.id);
  const { data: customizations } = itemIds.length
    ? await supabase.from("order_item_customizations").select("order_item_id, name_snapshot").in("order_item_id", itemIds)
    : { data: [] };
  const tableLabel = new Map((tables.data ?? []).map((t) => [t.id, t.label]));

  return list.map((o) => ({
    id: o.id,
    number: o.order_number,
    status: o.status,
    source: o.source,
    tableId: o.table_id,
    tableLabel: o.table_id ? (tableLabel.get(o.table_id) ?? null) : null,
    sessionId: o.table_session_id,
    notes: o.notes,
    placedAt: o.placed_at,
    estimatedReadyAt: o.estimated_ready_at,
    totalMinor: Number(o.total_minor),
    rejectionReason: o.rejection_reason,
    guestPayment:
      o.guest_pay_timing && o.guest_pay_method
        ? { timing: o.guest_pay_timing === "now" ? "now" : "later", method: o.guest_pay_method, status: payStatus(o.guest_pay_status) }
        : null,
    delivery: (() => {
      const d = deliveryByOrder.get(o.id);
      return d
        ? {
            channelOrderId: d.channel_order_id,
            externalState: d.external_state,
            platformTotalMinor: d.platform_total_minor === null ? null : Number(d.platform_total_minor),
            paymentOption: d.payment_option,
            customerName: d.customer_name,
          }
        : null;
    })(),
    items: (items.data ?? [])
      .filter((i) => i.order_id === o.id)
      .map((i) => ({
        id: i.id,
        name: i.name_snapshot,
        variant: i.variant_name_snapshot,
        quantity: i.quantity,
        status: i.status,
        stationId: i.station_id,
        instructions: i.special_instructions,
        lineTotalMinor: Number(i.line_total_minor),
        options: (customizations ?? []).filter((c) => c.order_item_id === i.id).map((c) => c.name_snapshot),
      })),
  }));
}

export type KitchenTicket = {
  id: string;
  status: ItemStatus;
  stationId: string | null;
  createdAt: string;
  readyAt: string | null;
  order: Pick<LiveOrder, "id" | "number" | "status" | "tableLabel" | "notes" | "placedAt" | "source" | "delivery">;
  items: LiveOrderItem[];
};

/** Open tickets plus tickets bumped in the last 30 minutes (for recall). RLS: kitchen.view. */
export async function loadKitchenTickets(restaurantId: string, branchId: string): Promise<KitchenTicket[]> {
  const supabase = await getSupabaseServerClient();
  const recent = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: tickets } = await supabase
    .from("kitchen_tickets")
    .select("id, order_id, station_id, status, created_at, ready_at")
    .eq("restaurant_id", restaurantId)
    .eq("branch_id", branchId)
    .or(`status.in.(pending,accepted,preparing),and(status.eq.ready,ready_at.gte.${recent})`)
    .order("created_at")
    .limit(200);
  if (!tickets?.length) return [];
  const orders = await loadOrdersByIds([...new Set(tickets.map((t) => t.order_id))]);
  const byId = new Map(orders.map((o) => [o.id, o]));
  return tickets.flatMap((t) => {
    const order = byId.get(t.order_id);
    if (!order || order.status === "rejected" || order.status === "cancelled") return [];
    return [
      {
        id: t.id,
        status: t.status,
        stationId: t.station_id,
        createdAt: t.created_at,
        readyAt: t.ready_at,
        order: { id: order.id, number: order.number, status: order.status, tableLabel: order.tableLabel, notes: order.notes, placedAt: order.placedAt, source: order.source, delivery: order.delivery },
        items: order.items.filter((i) => i.stationId === t.station_id && i.status !== "cancelled" && i.status !== "rejected"),
      },
    ];
  });
}

async function loadOrdersByIds(ids: string[]): Promise<LiveOrder[]> {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.from("orders").select(ORDER_COLUMNS).in("id", ids);
  return hydrate(data ?? []);
}
