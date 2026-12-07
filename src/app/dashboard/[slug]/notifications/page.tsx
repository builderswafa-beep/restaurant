import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { NotificationsList } from "@/features/notifications/components/notifications-list";
import { loadNotifications } from "@/features/notifications/data";
import { getStaffContext } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ params }: PageProps<"/dashboard/[slug]/notifications">) {
  const { slug } = await params;
  const ctx = await getStaffContext(slug);
  const items = await loadNotifications(ctx);
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Alerts for your role: new orders, dishes ready to serve, table requests, guests waiting, online payments and low stock."
      />
      <NotificationsList
        slug={ctx.restaurant.slug}
        items={items}
        branches={Object.fromEntries(ctx.branches.map((b) => [b.id, b.name]))}
      />
    </>
  );
}
