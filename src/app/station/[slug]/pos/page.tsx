import type { Metadata } from "next";
import PosPage from "@/app/dashboard/[slug]/pos/page";

export const metadata: Metadata = { title: "POS & Billing" };

/** Same screen as the dashboard's POS page, inside the full-screen station layout. */
export default function PosStationPage(props: PageProps<"/station/[slug]/pos">) {
  return <PosPage params={props.params} searchParams={props.searchParams} />;
}
