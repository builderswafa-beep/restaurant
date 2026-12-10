import type { Metadata } from "next";
import WaitersPage from "@/app/dashboard/[slug]/waiters/page";

export const metadata: Metadata = { title: "Waiter" };

/** Same screen as the dashboard's Waiters page, inside the full-screen station layout. */
export default function WaiterStationPage(props: PageProps<"/station/[slug]/waiter">) {
  return <WaitersPage params={props.params} searchParams={props.searchParams} />;
}
