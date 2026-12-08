import type { Permission } from "@/lib/auth/permissions";

export type NavIcon =
  | "overview" | "orders" | "menu" | "categories" | "food3d" | "tables" | "kitchen" | "waiters" | "pos"
  | "payments" | "reservations" | "inventory" | "suppliers" | "customers" | "reviews" | "loyalty" | "coupons"
  | "staff" | "branches" | "analytics" | "reports" | "notifications" | "settings";

export type NavItem = {
  /** Path segment under /dashboard/[slug]. Empty string = overview. */
  segment: string;
  label: string;
  icon: NavIcon;
  /** null = every staff member of the restaurant. */
  permission: Permission | null;
  /** Only implemented, working sections are shown. See PROJECT_STATUS.md for the roadmap. */
  ready: boolean;
  group: "Operations" | "Menu" | "Business" | "Administration";
};

export const NAV_ITEMS: readonly NavItem[] = [
  { segment: "", label: "Overview", icon: "overview", permission: "dashboard.view", ready: true, group: "Operations" },
  { segment: "orders", label: "Live Orders", icon: "orders", permission: "orders.view", ready: true, group: "Operations" },
  { segment: "tables", label: "Tables and QR Codes", icon: "tables", permission: "tables.view", ready: true, group: "Operations" },
  { segment: "kitchen", label: "Kitchen Display", icon: "kitchen", permission: "kitchen.view", ready: true, group: "Operations" },
  { segment: "waiters", label: "Waiters", icon: "waiters", permission: "service.handle", ready: true, group: "Operations" },
  { segment: "pos", label: "POS and Billing", icon: "pos", permission: "billing.view", ready: true, group: "Operations" },
  { segment: "reservations", label: "Reservations", icon: "reservations", permission: "reservations.view", ready: true, group: "Operations" },
  { segment: "menu", label: "Menu Management", icon: "menu", permission: "menu.view", ready: true, group: "Menu" },
  { segment: "categories", label: "Categories", icon: "categories", permission: "menu.view", ready: true, group: "Menu" },
  { segment: "food-3d", label: "3D Food Library", icon: "food3d", permission: "menu.view", ready: true, group: "Menu" },
  { segment: "payments", label: "Payments", icon: "payments", permission: "billing.view", ready: true, group: "Business" },
  { segment: "inventory", label: "Inventory", icon: "inventory", permission: "inventory.view", ready: true, group: "Business" },
  { segment: "suppliers", label: "Suppliers", icon: "suppliers", permission: "inventory.view", ready: true, group: "Business" },
  { segment: "customers", label: "Customers", icon: "customers", permission: "customers.view", ready: true, group: "Business" },
  { segment: "reviews", label: "Guest Reviews", icon: "reviews", permission: "feedback.view", ready: true, group: "Business" },
  { segment: "loyalty", label: "Loyalty and Rewards", icon: "loyalty", permission: "customers.view", ready: true, group: "Business" },
  { segment: "coupons", label: "Coupons and Offers", icon: "coupons", permission: "customers.view", ready: true, group: "Business" },
  { segment: "analytics", label: "Analytics", icon: "analytics", permission: "analytics.view", ready: true, group: "Business" },
  { segment: "reports", label: "Reports", icon: "reports", permission: "reports.export", ready: true, group: "Business" },
  { segment: "staff", label: "Staff and Permissions", icon: "staff", permission: "staff.view", ready: true, group: "Administration" },
  { segment: "branches", label: "Branches", icon: "branches", permission: "dashboard.view", ready: true, group: "Administration" },
  { segment: "notifications", label: "Notifications", icon: "notifications", permission: null, ready: true, group: "Administration" },
  { segment: "settings", label: "Restaurant Settings", icon: "settings", permission: "settings.manage", ready: true, group: "Administration" },
];
