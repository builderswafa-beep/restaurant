import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { Food3dLibrary } from "@/features/food-3d/components/food-3d-library";
import { loadLibrary } from "@/features/food-3d/data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "3D Food Library" };

export default async function Food3dPage({
  params,
  searchParams,
}: PageProps<"/dashboard/[slug]/food-3d">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await requirePermission(slug, "menu.view");
  const items = await loadLibrary(ctx.restaurant.id);
  return (
    <>
      <PageHeader
        title="3D Food Library"
        description="Let guests turn a dish around in 3D and place it on their table in AR. Upload real scans or models of your dishes; nothing is shown until you publish it."
      />
      <Food3dLibrary
        slug={ctx.restaurant.slug}
        restaurantId={ctx.restaurant.id}
        items={items}
        canManage={ctx.can("menu.manage")}
        canPublish={ctx.can("menu.publish")}
        initialItemId={typeof query.item === "string" ? query.item : null}
      />
    </>
  );
}
