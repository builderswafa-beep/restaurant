import { STAFF_EMAIL_SUFFIX } from "@/features/staff/staff-login";
import { formatPhone } from "./phone";

/** The phone (+digits) or email a customer session is signed in with; staff username logins don't count. */
export function signedInContact(claims: { phone?: unknown; email?: unknown }): string | null {
  const phone = typeof claims.phone === "string" ? claims.phone.replace(/\D/g, "") : "";
  if (phone) return `+${phone}`;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (email && !email.endsWith(STAFF_EMAIL_SUFFIX)) return email;
  return null;
}

/** Show a phone number nicely, or an email as it is. */
export function formatContact(value: string | null | undefined): string {
  if (!value) return "";
  return value.includes("@") ? value : formatPhone(value);
}
