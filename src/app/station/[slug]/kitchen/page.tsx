import type { Metadata } from "next";
import KitchenPage from "@/app/dashboard/[slug]/kitchen/page";

export const metadata: Metadata = { title: "Kitchen" };

/** Same screen as the dashboard's Kitchen display, inside the full-screen station layout. */
export default function KitchenStationPage(props: PageProps<"/station/[slug]/kitchen">) {
  return <KitchenPage params={props.params} searchParams={props.searchParams} />;
}
