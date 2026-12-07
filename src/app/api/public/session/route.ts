import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  allow,
  guestError,
  ipKey,
  json,
  newGuestToken,
  readGuestHash,
  rejectCrossSite,
  setGuestCookie,
  sha256,
} from "@/features/guest/guest-api";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { qrTokenSchema } from "@/lib/validation/tables";

const joinSchema = z.object({
  token: qrTokenSchema,
  pin: z.string().regex(/^\d{4,6}$/).nullable().optional(),
});

/** Current guest state (orders, requests). 401 when the device has no live session. */
export async function GET() {
  try {
    const hash = await readGuestHash();
    if (!hash) return json({ error: "No active table session." }, 401);
    const { data, error } = await getSupabaseAdminClient().rpc("guest_session_state", { p_guest_token_hash: hash });
    if (error) return guestError(error);
    return json(data);
  } catch (error) {
    return guestError(error);
  }
}

/** Joins (or opens) the table session for the scanned QR code and sets the device cookie. */
export async function POST(request: NextRequest) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const parsed = joinSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request." }, 422);
  const { token, pin } = parsed.data;

  try {
    // PIN guessing is limited per device IP and per table.
    if (!(await allow(ipKey(request, "guest-join"), 20, 60)) || !(await allow(`guest-join-table:${sha256(token).slice(0, 32)}`, 60, 600))) {
      return json({ error: "Too many attempts. Please wait a minute and try again." }, 429);
    }
    const admin = getSupabaseAdminClient();
    const existing = request.cookies.get("dineos_guest")?.value;
    let raw = existing && /^[A-Za-z0-9_-]{43}$/.test(existing) ? existing : newGuestToken();
    const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? undefined;
    const open = (t: string) =>
      admin.rpc("open_guest_session", { p_qr_token: token, p_guest_token_hash: sha256(t), p_pin: pin ?? undefined, p_user_agent: userAgent });

    let result = await open(raw);
    if (result.error?.message === "guest_token_in_use") {
      // The device's cookie belongs to another table or an ended visit: start fresh.
      raw = newGuestToken();
      result = await open(raw);
    }
    if (result.error) return guestError(result.error);

    const state = await admin.rpc("guest_session_state", { p_guest_token_hash: sha256(raw) });
    if (state.error) return guestError(state.error);
    const response = json(state.data);
    setGuestCookie(response, raw);
    return response;
  } catch (error) {
    return guestError(error);
  }
}
