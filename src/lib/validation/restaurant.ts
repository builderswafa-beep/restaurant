import { z } from "zod";
import { UPI_VPA_PATTERN } from "@/lib/upi";

export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD"] as const;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/, "3–48 characters: lowercase letters, numbers and hyphens");

const timezone = z
  .string()
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone");

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #9a3412");

export const onboardingSchema = z.object({
  name: z.string().trim().min(2, "Enter the restaurant name").max(120),
  slug: slugSchema,
  branchName: z.string().trim().min(2, "Enter the first branch name").max(120),
  currency: z.enum(SUPPORTED_CURRENCIES),
  timezone,
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const restaurantProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().max(200).optional().or(z.literal("")),
  brandPrimary: hexColor,
  brandAccent: hexColor,
  currency: z.enum(SUPPORTED_CURRENCIES),
  timezone,
  defaultLocale: z.string().trim().min(2).max(10),
  taxRegistrationId: z.string().trim().max(30).optional().or(z.literal("")),
});
export type RestaurantProfileInput = z.infer<typeof restaurantProfileSchema>;

export const restaurantOperationsSchema = z.object({
  welcomeMessage: z.string().trim().max(280).optional().or(z.literal("")),
  pricesIncludeTax: z.boolean(),
  serviceChargePercent: z.number().min(0).max(50).multipleOf(0.01),
  requireTablePin: z.boolean(),
  requireWaiterApproval: z.boolean(),
  guestSessionTtlMinutes: z.number().int().min(15).max(1440),
  allowCustomerBillRequest: z.boolean(),
  kitchenDelayMinutes: z.number().int().min(1).max(240),
  orderNumberPrefix: z.string().trim().max(6).regex(/^[A-Z0-9-]*$/, "Uppercase letters, numbers and hyphens only"),
  invoicePrefix: z.string().trim().min(1).max(10).regex(/^[A-Z0-9-]+$/, "Uppercase letters, numbers and hyphens only"),
  receiptHeader: z.string().trim().max(500).optional().or(z.literal("")),
  receiptFooter: z.string().trim().max(500).optional().or(z.literal("")),
  upiVpa: z
    .string()
    .trim()
    .regex(UPI_VPA_PATTERN, "Enter a UPI ID like yourshop@okaxis")
    .optional()
    .or(z.literal("")),
  googleReviewUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^https:\/\/\S+$/,"Paste the full link, starting with https://")
    .optional()
    .or(z.literal("")),
});
export type RestaurantOperationsInput = z.infer<typeof restaurantOperationsSchema>;

export const branchSchema = z.object({
  name: z.string().trim().min(2, "Enter a branch name").max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, "2–8 uppercase letters or numbers"),
  addressLine1: z.string().trim().max(200).optional().or(z.literal("")),
  city: z.string().trim().max(100).optional().or(z.literal("")),
  state: z.string().trim().max(100).optional().or(z.literal("")),
  postalCode: z.string().trim().max(20).optional().or(z.literal("")),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  taxRegistrationId: z.string().trim().max(30).optional().or(z.literal("")),
});
export type BranchInput = z.infer<typeof branchSchema>;

export const inviteStaffSchema = z.object({
  displayName: z.string().trim().min(2, "Enter the person's name").max(80),
  email: z.email("Enter a valid email").trim().toLowerCase(),
  roleId: z.uuid("Choose a role"),
  branchId: z.uuid().nullable(),
});
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export const updateMembershipSchema = z.object({
  roleId: z.uuid("Choose a role"),
  branchId: z.uuid().nullable(),
});
export type UpdateMembershipInput = z.infer<typeof updateMembershipSchema>;
