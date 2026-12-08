import type { NextRequest } from "next/server";
import { z } from "zod";
import { allow, guestError, json, readGuestHash, rejectCrossSite } from "@/features/guest/guest-api";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const feedbackSchema = z.object({
  foodRating: z.number().int().min(1).max(5),
  serviceRating: z.number().int().min(1).max(5).nullable().optional(),
  comment: z.string().trim().max(1000).optional(),
});

/** Whether this device may review its visit (the table's bill is paid). Never an error for "no". */
export async function GET() {
  try {
    const hash = await readGuestHash();
    if (!hash) return json({ eligible: false });
    const { data, error } = await getSupabaseAdminClient().rpc("guest_feedback_state", { p_guest_token_hash: hash });
    if (error) return guestError(error);
    return json(data);
  } catch (error) {
    return guestError(error);
  }
}

/** Saves one review per device per visit; repeats are ignored by the database. */
export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const parsed = feedbackSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Please choose a star rating for the food." }, 422);

  try {
    const hash = await readGuestHash();
    if (!hash) return json({ error: "Your session has ended. Scan the QR code on your table again." }, 401);
    if (!(await allow(`guest-feedback:${hash.slice(0, 32)}`, 5, 600))) {
      return json({ error: "Too many attempts. Please wait a moment." }, 429);
    }
    const v = parsed.data;
    const { data, error } = await getSupabaseAdminClient().rpc("submit_guest_feedback", {
      p_guest_token_hash: hash,
      p_food_rating: v.foodRating,
      p_service_rating: v.serviceRating ?? undefined,
      p_comment: v.comment || undefined,
    });
    if (error) return guestError(error);
    return json(data, 201);
  } catch (error) {
    return guestError(error);
  }
}
