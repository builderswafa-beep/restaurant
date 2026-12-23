import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { STATION_COOKIE, startStation } from "@/features/stations/pos-app";
import { allowedStations, stationHref } from "@/features/stations/stations";
import { getStaffContext } from "@/lib/auth/session";

/** Where the installed app starts: the station this device used last, or the first this user can use. */
export default async function StationIndexPage({ params }: PageProps<"/station/[slug]">) {
  const { slug } = await params;
  const ctx = await getStaffContext(slug);
  const saved = (await cookies()).get(STATION_COOKIE)?.value;
  const station = startStation(allowedStations((p) => ctx.can(p)), saved);
  if (!station) notFound();
  redirect(stationHref(ctx.restaurant.slug, station));
}
