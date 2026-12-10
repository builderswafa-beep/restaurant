import { notFound, redirect } from "next/navigation";
import { allowedStations, stationHref } from "@/features/stations/stations";
import { getStaffContext } from "@/lib/auth/session";

/** Opens the first station this user can use. */
export default async function StationIndexPage({ params }: PageProps<"/station/[slug]">) {
  const { slug } = await params;
  const ctx = await getStaffContext(slug);
  const [first] = allowedStations((p) => ctx.can(p));
  if (!first) notFound();
  redirect(stationHref(ctx.restaurant.slug, first));
}
