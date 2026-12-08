import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ReviewRow = {
  id: string;
  rating: number;
  foodRating: number | null;
  serviceRating: number | null;
  comment: string | null;
  createdAt: string;
  branchName: string | null;
  tableLabel: string | null;
  orderNumber: string | null;
};

export type ReviewSummary = {
  count: number;
  average: number | null;
  foodAverage: number | null;
  serviceAverage: number | null;
  withComments: number;
  /** Count of reviews per overall star, index 0 = 1 star … index 4 = 5 stars. */
  distribution: [number, number, number, number, number];
};

export type ReviewFilter = { rating: number | null; withComments: boolean };

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Every review's ratings for the summary (RLS: feedback.view). */
export async function loadReviewSummary(restaurantId: string): Promise<ReviewSummary> {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("feedback")
    .select("rating, food_rating, service_rating, comment")
    .eq("restaurant_id", restaurantId)
    .limit(10000);
  const rows = data ?? [];
  const distribution: ReviewSummary["distribution"] = [0, 0, 0, 0, 0];
  for (const r of rows) distribution[r.rating - 1] += 1;
  return {
    count: rows.length,
    average: avg(rows.map((r) => r.rating)),
    foodAverage: avg(rows.flatMap((r) => (r.food_rating ? [r.food_rating] : []))),
    serviceAverage: avg(rows.flatMap((r) => (r.service_rating ? [r.service_rating] : []))),
    withComments: rows.filter((r) => r.comment && r.comment.trim()).length,
    distribution,
  };
}

/** Newest reviews first, with the table, order and branch they came from. */
export async function loadReviews(
  restaurantId: string,
  filter: ReviewFilter,
  limit: number,
): Promise<{ rows: ReviewRow[]; hasMore: boolean }> {
  const supabase = await getSupabaseServerClient();
  let query = supabase
    .from("feedback")
    .select("id, rating, food_rating, service_rating, comment, created_at, branch_id, table_session_id, order_id")
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false })
    .limit(limit + 1);
  if (filter.rating) query = query.eq("rating", filter.rating);
  if (filter.withComments) query = query.not("comment", "is", null);
  const { data } = await query;
  const list = (data ?? []).slice(0, limit);

  const sessionIds = [...new Set(list.flatMap((r) => (r.table_session_id ? [r.table_session_id] : [])))];
  const orderIds = [...new Set(list.flatMap((r) => (r.order_id ? [r.order_id] : [])))];
  const branchIds = [...new Set(list.map((r) => r.branch_id))];
  const [sessions, orders, branches] = await Promise.all([
    sessionIds.length
      ? supabase.from("table_sessions").select("id, restaurant_tables(label)").in("id", sessionIds)
      : { data: [] },
    orderIds.length ? supabase.from("orders").select("id, order_number").in("id", orderIds) : { data: [] },
    branchIds.length ? supabase.from("branches").select("id, name").in("id", branchIds) : { data: [] },
  ]);
  const tableBySession = new Map(
    (sessions.data ?? []).map((s) => [s.id, (s.restaurant_tables as unknown as { label: string } | null)?.label ?? null]),
  );
  const orderNumber = new Map((orders.data ?? []).map((o) => [o.id, o.order_number]));
  const branchName = new Map((branches.data ?? []).map((b) => [b.id, b.name]));

  return {
    hasMore: (data ?? []).length > limit,
    rows: list.map((r) => ({
      id: r.id,
      rating: r.rating,
      foodRating: r.food_rating,
      serviceRating: r.service_rating,
      comment: r.comment?.trim() || null,
      createdAt: r.created_at,
      branchName: branchName.get(r.branch_id) ?? null,
      tableLabel: r.table_session_id ? (tableBySession.get(r.table_session_id) ?? null) : null,
      orderNumber: r.order_id ? (orderNumber.get(r.order_id) ?? null) : null,
    })),
  };
}
