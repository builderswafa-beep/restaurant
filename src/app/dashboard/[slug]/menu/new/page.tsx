import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { ItemEditor } from "@/features/menu/components/item-editor";
import { loadEditorOptions } from "@/features/menu/editor-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New menu item" };

export default async function NewMenuItemPage({ params, searchParams }: PageProps<"/dashboard/[slug]/menu/new">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await requirePermission(slug, "menu.manage");
  const options = await loadEditorOptions(ctx);
  const base = `/dashboard/${ctx.restaurant.slug}/menu`;

  const requestedCategory = typeof query.category === "string" ? query.category : "";
  const categoryId = options.categories.some((c) => c.id === requestedCategory) ? requestedCategory : (options.categories[0]?.id ?? "");

  return (
    <>
      <PageHeader
        title="New menu item"
        description="New items start as drafts. Guests see them after they are published."
        actions={
          <Button asChild variant="outline">
            <Link href={base}>
              <ArrowLeft /> Menu
            </Link>
          </Button>
        }
      />
      {options.categories.length === 0 ? (
        <EmptyState title="Create a category first" />
      ) : (
        <ItemEditor
          slug={ctx.restaurant.slug}
          itemId={null}
          currency={ctx.restaurant.currency}
          canPublish={ctx.can("menu.publish")}
          isPublished={false}
          options={options}
          defaults={{
            name: "",
            categoryId,
            description: "",
            ingredientsText: "",
            price: "",
            compareAtPrice: "",
            dietType: "veg",
            isVegan: false,
            isGlutenFree: false,
            spiceLevel: 0,
            prepTimeMinutes: null,
            portionLabel: "",
            caloriesKcal: null,
            maxQuantityPerOrder: 20,
            allowSpecialInstructions: true,
            isPopular: false,
            isChefRecommended: false,
            isBestseller: false,
            stationId: null,
            taxRuleId: null,
            allergenIds: [],
            addonGroupIds: [],
            variants: [],
          }}
        />
      )}
    </>
  );
}
