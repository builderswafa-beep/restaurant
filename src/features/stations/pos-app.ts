import type { StationKey } from "./stations";

/** Remembers which staff screen this device used last, so the installed app opens on it. */
export const STATION_COOKIE = "dineos_station";

/** Addresses of a restaurant's installable staff app. */
export function posAppPaths(slug: string) {
  return {
    /** Opens the device's last staff screen, or the staff sign-in. */
    start: `/station/${slug}`,
    manifest: `/staff-login/${slug}/manifest.webmanifest`,
    icon: `/staff-login/${slug}/app-icon`,
    signIn: `/staff-login/${slug}`,
  };
}

/** The screen the app opens on: the device's last one if this person may use it, else their first. */
export function startStation(allowed: StationKey[], saved: string | undefined): StationKey | undefined {
  return allowed.find((s) => s === saved) ?? allowed[0];
}
