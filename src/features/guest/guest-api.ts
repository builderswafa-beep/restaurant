import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { ConfigurationError, publicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { describeOrderError } from "@/lib/order-errors";

export const GUEST_COOKIE = "dineos_guest";
const COOKIE_MAX_AGE = 60 * 60 * 24; // the database enforces the real session TTL

export const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Raw cookie token → its sha256 (only the hash is ever sent to the database). */
export async function readGuestHash(): Promise<string | null> {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? sha256(token) : null;
}

export function newGuestToken(): string {
  return randomBytes(32).toString("base64url");
}

export function setGuestCookie(response: NextResponse, token: string) {
  response.cookies.set(GUEST_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Fixed-window limiter backed by public.rate_limit_hit. Returns true when allowed. */
export async function allow(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await getSupabaseAdminClient().rpc("rate_limit_hit", {
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  return error ? true : data !== false; // fail open on limiter errors; the RPCs still validate everything
}

export function ipKey(request: NextRequest, scope: string) {
  return `${scope}:${sha256(clientIp(request)).slice(0, 32)}`;
}

/**
 * Cookie-authenticated POSTs must come from our own pages (defence in depth on
 * top of SameSite=Lax): require JSON and a matching Origin.
 */
export function rejectCrossSite(request: NextRequest): NextResponse | null {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return json({ error: "Unsupported request." }, 415);
  }
  const origin = request.headers.get("origin");
  if (origin) {
    const allowed = new Set([request.nextUrl.origin]);
    try {
      allowed.add(new URL(publicEnv().NEXT_PUBLIC_APP_URL).origin);
    } catch {
      /* configuration error handled elsewhere */
    }
    if (!allowed.has(origin)) return json({ error: "Forbidden." }, 403);
  }
  return null;
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

const STATUS: Record<string, number> = {
  qr_invalid: 404,
  guest_invalid: 401,
  invalid_pin: 403,
  guest_pending: 403,
  bill_request_disabled: 403,
  feedback_unavailable: 403,
  payment_report_unavailable: 409,
  invalid_quantity: 422,
  invalid_options: 422,
  invalid_request: 422,
};

/** Maps a database exception (raised with a stable code) to an HTTP response. */
export function guestError(error: unknown): NextResponse {
  if (error instanceof ConfigurationError) {
    return json(
      { error: "Ordering isn't available yet. Please ask your server." },
      503,
    );
  }
  const e = error as { message?: string; details?: string | null } | null;
  const message = describeOrderError(e);
  if (!message || e?.message === "forbidden") {
    console.error("guest api error", error);
    return json(
      { error: "Something went wrong. Please try again or ask your server." },
      500,
    );
  }
  return json({ error: message, code: e?.message }, STATUS[e!.message!] ?? 409);
}
