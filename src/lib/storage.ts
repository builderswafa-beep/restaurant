import { publicEnv } from "@/lib/env";

export const MENU_MEDIA_BUCKET = "menu-media";
export const FOOD_3D_BUCKET = "food-3d";
export const BRANDING_BUCKET = "branding";

/** URL of an object in a public bucket. Paths always start with the restaurant id. */
export function publicStorageUrl(bucket: string, path: string): string {
  const base = publicEnv().NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
  return `${base}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Local Supabase (127.0.0.1 / localhost) can't go through the image optimiser, which blocks private IPs. */
export function isLocalStorageUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

/** Public URL of a restaurant logo, or null when none is set. */
export function restaurantLogoUrl(logoPath: string | null | undefined): string | null {
  return logoPath ? publicStorageUrl(BRANDING_BUCKET, logoPath) : null;
}
