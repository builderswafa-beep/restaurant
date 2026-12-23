import type { z } from "zod";

export type FieldErrors = Record<string, string[] | undefined>;

export type ActionResult<T = null> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

export const ok = <T,>(data: T, message?: string): ActionResult<T> => ({ ok: true, data, message });
export const fail = (error: string, fieldErrors?: FieldErrors): ActionResult<never> => ({ ok: false, error, fieldErrors });

export function fromZodError(error: z.ZodError): ActionResult<never> {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fail("Please correct the highlighted fields.", fieldErrors);
}

type PgLikeError = { code?: string; message: string; hint?: string | null; details?: string | null };

/**
 * Translates Postgres / PostgREST errors into safe, human messages.
 * Raw SQL error text is never shown to end users.
 */
export function describeDbError(error: PgLikeError, fallback = "Something went wrong. Please try again."): string {
  switch (error.code) {
    case "23505":
      return "That value is already in use.";
    case "23503":
      return "This record is linked to something that no longer exists.";
    case "23514":
    case "22023":
      return "Some values are outside the allowed range.";
    case "23P01":
      return "This conflicts with an existing booking.";
    case "42501":
    case "PGRST301":
      return "You don't have permission to do that.";
    case "P0402":
      return error.hint ? `Plan limit reached. ${error.hint}` : "Your subscription plan limit has been reached.";
    case "P0001":
      return error.message;
    default:
      return fallback;
  }
}

/** Only allow same-origin relative redirects (prevents open-redirects via ?next=). */
export function safeNextPath(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string") return fallback;
  // Browsers drop tabs and line breaks and read "\\" as "/", so "/<tab>/evil.com" would leave the site.
  if (!next.startsWith("/") || /[\s\\]/.test(next)) return fallback;
  const base = "https://same-origin.invalid";
  if (!URL.canParse(next, base)) return fallback;
  const url = new URL(next, base);
  return url.origin === base && !url.pathname.startsWith("//") ? next : fallback;
}
