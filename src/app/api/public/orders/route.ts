import type { NextRequest } from "next/server";
import { z } from "zod";
import { allow, guestError, json, readGuestHash, rejectCrossSite } from "@/features/guest/guest-api";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

// Shape check only: every id, price, option rule and limit is validated by place_guest_order.
const orderSchema = z.object({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,100}$/),
  notes: z.string().trim().max(500).optional(),
  // The guest's intent only; staff still collect and record the payment.
  payment: z
    .object({ timing: z.enum(["now", "later"]), method: z.enum(["cash", "card", "upi"]) })
    .optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.uuid(),
        variantId: z.uuid().nullable().optional(),
        quantity: z.number().int().min(1).max(999),
        addonIds: z.array(z.uuid()).max(30).default([]),
        instructions: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const parsed = orderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Your cart couldn't be read. Please try again." }, 422);

  try {
    const hash = await readGuestHash();
    if (!hash) return json({ error: "Your session has ended. Scan the QR code on your table again." }, 401);
    if (!(await allow(`guest-order:${hash.slice(0, 32)}`, 10, 60))) {
      return json({ error: "Too many orders in a short time. Please wait a moment." }, 429);
    }
    const v = parsed.data;
    const { data, error } = await getSupabaseAdminClient().rpc("place_guest_order", {
      p_guest_token_hash: hash,
      p_idempotency_key: v.idempotencyKey,
      p_notes: v.notes || undefined,
      p_pay_timing: v.payment?.timing,
      p_pay_method: v.payment?.method,
      p_items: v.items.map((i) => ({
        menu_item_id: i.menuItemId,
        variant_id: i.variantId ?? null,
        quantity: i.quantity,
        addon_ids: i.addonIds,
        instructions: i.instructions || null,
      })),
    });
    if (error) return guestError(error);
    return json(data, 201);
  } catch (error) {
    return guestError(error);
  }
}
