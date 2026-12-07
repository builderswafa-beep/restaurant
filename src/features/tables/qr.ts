import "server-only";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { publicEnv } from "@/lib/env";

/** 24 random bytes → 32 URL-safe characters (192 bits). */
export function generateQrToken(): string {
  return randomBytes(24).toString("base64url");
}

export function guestMenuUrl(restaurantSlug: string, token: string): string {
  return `${publicEnv().NEXT_PUBLIC_APP_URL}/menu/${encodeURIComponent(restaurantSlug)}/${token}`;
}

/** Print-quality SVG with medium error correction (survives small smudges on table cards). */
export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1c1917", light: "#ffffff" } });
}
