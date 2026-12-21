"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { pushPendingStatusesQuietly } from "@/features/delivery/sync";

const id = z.uuid();

function rpcFailure(error: { message?: string; details?: string | null }, fallback: string): ActionResult<never> {
  const text = describeOrderError(error);
  if (error.message === "invalid_transition") refresh();
  return fail(text ?? fallback);
}

export async function orderAction(slug: string, orderId: string, action: "accept" | "reject" | "cancel" | "serve", reason?: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!id.safeParse(orderId).success || !["accept", "reject", "cancel", "serve"].includes(action)) return fail("Unknown order.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("set_order_status", { p_order: orderId, p_action: action, p_reason: reason?.trim() || undefined });
  if (error) return rpcFailure(error, "Could not update the order.");
  // Swiggy/Zomato orders: send the queued status to UrbanPiper after responding.
  after(() => pushPendingStatusesQuietly(ctx.restaurant.id));
  refresh();
  const done = { accept: "Order accepted.", reject: "Order rejected.", cancel: "Order cancelled.", serve: "Marked as served." };
  return ok(null, done[action]);
}

export async function ticketAction(slug: string, ticketId: string, status: "accepted" | "preparing" | "ready"): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!id.safeParse(ticketId).success || !["accepted", "preparing", "ready"].includes(status)) return fail("Unknown ticket.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("set_ticket_status", { p_ticket: ticketId, p_status: status });
  if (error) return rpcFailure(error, "Could not update the ticket.");
  after(() => pushPendingStatusesQuietly(ctx.restaurant.id));
  refresh();
  return ok(null);
}

export async function serviceRequestAction(slug: string, requestId: string, status: "acknowledged" | "completed" | "cancelled"): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(requestId).success) return fail("Unknown request.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_service_request", { p_request: requestId, p_status: status });
  if (error) return rpcFailure(error, "Could not update the request.");
  refresh();
  return ok(null);
}

export async function guestApprovalAction(slug: string, guestId: string, status: "approved" | "rejected"): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(guestId).success) return fail("Unknown guest.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("set_guest_status", { p_guest: guestId, p_status: status });
  if (error) return rpcFailure(error, "Could not update the guest.");
  refresh();
  return ok(null, status === "approved" ? "Phone approved." : "Phone rejected.");
}

export async function openSessionAction(slug: string, tableId: string, partySize: number | null): Promise<ActionResult<{ sessionId: string; pin: string | null }>> {
  await getStaffContext(slug);
  if (!id.safeParse(tableId).success) return fail("Unknown table.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("open_table_session", { p_table: tableId, p_party_size: partySize ?? undefined });
  if (error) return rpcFailure(error, "Could not open the table.");
  const result = data as { session_id: string; join_pin: string | null };
  refresh();
  return ok({ sessionId: result.session_id, pin: result.join_pin }, "Table opened.");
}

export async function closeSessionAction(slug: string, sessionId: string): Promise<ActionResult> {
  await getStaffContext(slug);
  if (!id.safeParse(sessionId).success) return fail("Unknown session.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("close_table_session", { p_session: sessionId });
  if (error) return rpcFailure(error, "Could not close the table.");
  refresh();
  return ok(null, "Table closed.");
}

const staffOrderSchema = z.object({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,100}$/),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.uuid(),
        variantId: z.uuid().nullable(),
        quantity: z.number().int().min(1).max(999),
        addonIds: z.array(z.uuid()).max(30),
        instructions: z.string().trim().max(300),
      }),
    )
    .min(1)
    .max(50),
});

/** Waiter places an order for a table. Pricing and validation happen in place_order. */
export async function staffOrderAction(slug: string, sessionId: string, input: z.infer<typeof staffOrderSchema>): Promise<ActionResult<{ orderNumber: string }>> {
  await getStaffContext(slug);
  const parsed = staffOrderSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !parsed.success) return fail("The order couldn't be read. Please try again.");
  const v = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("place_staff_order", {
    p_session: sessionId,
    p_idempotency_key: v.idempotencyKey,
    p_notes: v.notes || undefined,
    p_items: v.items.map((i) => ({
      menu_item_id: i.menuItemId,
      variant_id: i.variantId,
      quantity: i.quantity,
      addon_ids: i.addonIds,
      instructions: i.instructions || null,
    })),
  });
  if (error) return rpcFailure(error, "Could not place the order.");
  refresh();
  const result = data as { order_number: string };
  return ok({ orderNumber: result.order_number }, `Order ${result.order_number} sent to the kitchen.`);
}
