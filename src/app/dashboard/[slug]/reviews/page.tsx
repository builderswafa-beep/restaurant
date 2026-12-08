import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { ReviewsView } from "@/features/reviews/components/reviews-view";
import { loadReviewSummary, loadReviews } from "@/features/reviews/data";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Guest Reviews" };

const PAGE = 50;

export default async function ReviewsPage({ params, searchParams }: PageProps<"/dashboard/[slug]/reviews">) {
  const { slug } = await params;
  const sp = await searchParams;
  const ctx = await requirePermission(slug, "feedback.view");

  const ratingParam = Number(Array.isArray(sp.rating) ? sp.rating[0] : sp.rating);
  const rating = Number.isInteger(ratingParam) && ratingParam >= 1 && ratingParam <= 5 ? ratingParam : null;
  const withComments = (Array.isArray(sp.comments) ? sp.comments[0] : sp.comments) === "1";
  const showParam = Number(Array.isArray(sp.show) ? sp.show[0] : sp.show);
  const limit = Number.isInteger(showParam) && showParam > PAGE ? Math.min(showParam, 1000) : PAGE;
  const filter = { rating, withComments };

  const supabase = await getSupabaseServerClient();
  const [summary, list, { data: settings }] = await Promise.all([
    loadReviewSummary(ctx.restaurant.id),
    loadReviews(ctx.restaurant.id, filter, limit),
    supabase.from("restaurant_settings").select("google_review_url").eq("restaurant_id", ctx.restaurant.id).maybeSingle(),
  ]);

  return (
    <>
      <PageHeader title="Guest Reviews" description="What guests said after paying their bill, newest first." />
      <ReviewsView
        base={`/dashboard/${ctx.restaurant.slug}/reviews`}
        summary={summary}
        rows={list.rows}
        hasMore={list.hasMore}
        filter={filter}
        limit={limit}
        timeZone={ctx.restaurant.timezone}
        googleReviewUrl={settings?.google_review_url ?? null}
        canEditSettings={ctx.can("settings.manage")}
      />
    </>
  );
}
