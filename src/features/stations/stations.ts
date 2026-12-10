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

/** Dashboard section that each station replaces. */
const STATION_SEGMENT: Record<StationKey, string> = { waiter: "waiters", kitchen: "kitchen", pos: "pos" };

/**
 * Floor staff (no overview permission, at least one station) work only on their
 * station screens. The few admin pages their job still needs stay open.
 */
export function stationAccess(can: (permission: Permission) => boolean) {
  const stations = allowedStations(can);
  const stationOnly = !can("dashboard.view") && stations.length > 0;
  const extraSegments = new Set<string>(["notifications"]);
  if (can("menu.availability")) extraSegments.add("menu"); // mark dishes sold out
  return { stations, stationOnly, extraSegments };
}

/**
 * Where a station-only user should go instead of /dashboard/[slug]/<segment>,
 * or null when that page stays open to them.
 */
export function stationRedirect(slug: string, segment: string, access: ReturnType<typeof stationAccess>): string | null {
  if (!access.stationOnly) return null;
  if (access.extraSegments.has(segment)) return null;
  const same = access.stations.find((s) => STATION_SEGMENT[s] === segment);
  return stationHref(slug, same ?? access.stations[0]);
}
