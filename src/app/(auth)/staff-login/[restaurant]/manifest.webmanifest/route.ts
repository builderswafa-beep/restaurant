import type { NextRequest } from "next/server";
import { manifestResponse } from "@/features/customer-account/app-icon";
import { posAppPaths } from "@/features/stations/pos-app";
import { STATIONS, stationHref } from "@/features/stations/stations";
import { RESTAURANT_CODE_PATTERN } from "@/features/staff/staff-device";

/**
 * The installable staff app of one restaurant. Browsers read this without a login,
 * so it holds nothing but the restaurant code that is already in the address.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/staff-login/[restaurant]/manifest.webmanifest">) {
  const slug = (await ctx.params).restaurant.toLowerCase();
  if (!RESTAURANT_CODE_PATTERN.test(slug)) return new Response("Not found", { status: 404 });
  const app = posAppPaths(slug);
  return manifestResponse({
    id: app.start,
    name: "Dinezoq POS",
    shortName: "Dinezoq POS",
    startUrl: app.start,
    // Sign-in, stations and the dashboard live on different paths of this site.
    scope: "/",
    iconBase: app.icon,
    theme: "#222320",
    background: "#222320",
    shortcuts: STATIONS.map((s) => ({ name: s.label, url: stationHref(slug, s.key) })),
  });
}
