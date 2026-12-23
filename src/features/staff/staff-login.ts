import { z } from "zod";
import { passwordSchema } from "@/lib/validation/auth";

/**
 * Staff accounts created by the owner sign in with a username, not an email.
 * Supabase Auth still needs an email, so each account gets a private placeholder
 * address on the reserved ".invalid" domain. Nothing is ever sent to it.
 */
export const STAFF_EMAIL_SUFFIX = ".staff.dineos.invalid";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/, "Use 3–32 letters, numbers, dots, dashes or underscores, starting with a letter or number");

/** Placeholder sign-in address for a staff username in one restaurant. */
export function staffLoginEmail(restaurantId: string, username: string): string {
  return `${username}@r-${restaurantId}${STAFF_EMAIL_SUFFIX}`;
}

/** Whether an account is the one created for this username in this restaurant (never someone's own email account). */
export function isStaffLoginAccount(email: string | null | undefined, restaurantId: string, username: string): boolean {
  return email?.toLowerCase() === staffLoginEmail(restaurantId, username).toLowerCase();
}

/** What to show for an account: the username for staff logins, otherwise the email. */
export function accountLabel(email: string | null | undefined): string | undefined {
  if (!email) return undefined;
  if (!email.endsWith(STAFF_EMAIL_SUFFIX)) return email;
  return email.slice(0, email.indexOf("@"));
}

export const createStaffLoginSchema = z.object({
  displayName: z.string().trim().min(2, "Enter the person's name").max(80),
  username: usernameSchema,
  password: passwordSchema,
  roleId: z.uuid("Choose a role"),
  branchId: z.uuid().nullable(),
});
export type CreateStaffLoginInput = z.infer<typeof createStaffLoginSchema>;

export const resetStaffPasswordSchema = z.object({ password: passwordSchema });
export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordSchema>;

export const staffSignInSchema = z.object({
  restaurant: z.string().trim().toLowerCase().min(1, "Enter your restaurant code").max(80),
  username: z.string().trim().toLowerCase().min(1, "Enter your username").max(32),
  password: z.string().min(1, "Enter your password").max(128),
});
export type StaffSignInInput = z.infer<typeof staffSignInSchema>;
