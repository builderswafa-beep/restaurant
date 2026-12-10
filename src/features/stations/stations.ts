import type { Permission } from "@/lib/auth/permissions";

/** Full-screen work screens for floor staff, outside the admin dashboard. */
export type StationKey = "waiter" | "kitchen" | "pos";

export type Station = {
  key: StationKey;
  label: string;
  description: string;
  permission: Permission;
};

export const STATIONS: readonly Station[] = [
  { key: "waiter", label: "Waiter", description: "Tables, orders and service calls", permission: "service.handle" },
  { key: "kitchen", label: "Kitchen", description: "Live tickets for the kitchen display", permission: "kitchen.view" },
  { key: "pos", label: "POS & Billing", description: "Take orders, print bills, record payments", permission: "billing.view" },
];

/** Stations this user can open (permission checked for any branch, like the nav). */
export function allowedStations(can: (permission: Permission) => boolean): StationKey[] {
  return STATIONS.filter((s) => can(s.permission)).map((s) => s.key);
}

export const stationHref = (slug: string, key: StationKey) => `/station/${slug}/${key}`;
