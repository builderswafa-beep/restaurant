import type { NextRequest } from "next/server";
import { z } from "zod";
import { allow, guestError, json, readGuestHash, rejectCrossSite } from "@/features/guest/guest-api";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const requestSchema = z.object({
  type: z.enum(["waiter", "water", "cutlery", "assistance", "bill"]),
  note: z.string().trim().max(200).optional(),
});

/** Call waiter / water / cutlery / assistance / bill. Repeats return the open request. */
export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request." }, 422);
  try {
    const hash = await readGuestHash();
    if (!hash) return json({ error: "Your session has ended. Scan the QR code on your table again." }, 401);
    if (!(await allow(`guest-request:${hash.slice(0, 32)}`, 20, 300))) {
      return json({ error: "Your requests have been sent. Your server will be with you shortly." }, 429);
    }
    const { data, error } = await getSupabaseAdminClient().rpc("create_guest_service_request", {
      p_guest_token_hash: hash,
      p_type: parsed.data.type,
      p_note: parsed.data.note || undefined,
    });
    if (error) return guestError(error);
    return json({ id: data }, 201);
  } catch (error) {
    return guestError(error);
  }
}
