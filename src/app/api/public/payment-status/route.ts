import type { NextRequest } from "next/server";
import { z } from "zod";
import { allow, guestError, json, readGuestHash, rejectCrossSite } from "@/features/guest/guest-api";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const reportSchema = z.object({
  orderId: z.uuid(),
  paid: z.boolean(),
});

/**
 * Guest's answer on the pay-now screen: "I've paid" (staff check and record it)
 * or closed without paying (staff are told the payment is still pending).
 */
export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const parsed = reportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Something in the request wasn't valid. Please try again." }, 422);

  try {
    const hash = await readGuestHash();
    if (!hash) return json({ error: "Your session has ended. Scan the QR code on your table again." }, 401);
    if (!(await allow(`guest-pay-report:${hash.slice(0, 32)}`, 10, 600))) {
      return json({ error: "Too many attempts. Please wait a moment." }, 429);
    }
    const { data, error } = await getSupabaseAdminClient().rpc("guest_report_payment", {
      p_guest_token_hash: hash,
      p_order: parsed.data.orderId,
      p_paid: parsed.data.paid,
    });
    if (error) return guestError(error);
    return json(data);
  } catch (error) {
    return guestError(error);
  }
}
