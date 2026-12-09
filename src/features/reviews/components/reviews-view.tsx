import Link from "next/link";
import { ExternalLink, MessageSquareText, Star, UtensilsCrossed, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ReviewFilter, ReviewRow, ReviewSummary } from "../data";
import { tableTitle } from "@/lib/table-label";

function Stars({ value, size = "md", label }: { value: number; size?: "sm" | "md"; label: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${label}: ${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          className={cn(size === "sm" ? "size-3.5" : "size-4.5", n <= value ? "text-warning fill-current" : "text-muted-foreground/35")}
        />
      ))}
    </span>
  );
}

const one = (v: number | null) => (v === null ? "—" : v.toFixed(1));

function SummaryCard({ summary }: { summary: ReviewSummary }) {
  const max = Math.max(...summary.distribution, 1);
  return (
    <section aria-label="Review summary" className="bg-card shadow-elev-1 grid gap-6 rounded-3xl border p-5 md:grid-cols-[auto_1fr] md:gap-10 md:p-6">
      <div className="grid content-start gap-4">
        <div>
          <p className="text-muted-foreground text-sm">Average rating</p>
          <p className="font-display mt-1 flex items-baseline gap-1.5 text-4xl font-bold tracking-tight tabular-nums">
            {one(summary.average)}
            <span className="text-muted-foreground text-base font-medium">/ 5</span>
          </p>
          {summary.average !== null && <Stars value={Math.round(summary.average)} label="Average rating" />}
          <p className="text-muted-foreground mt-1 text-xs">
            {summary.count} {summary.count === 1 ? "review" : "reviews"} · {summary.withComments} with comments
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <div className="bg-muted/50 rounded-2xl p-3">
            <dt className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <UtensilsCrossed className="size-3.5" /> Food
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{one(summary.foodAverage)}</dd>
          </div>
          <div className="bg-muted/50 rounded-2xl p-3">
            <dt className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <UserRound className="size-3.5" /> Service
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{one(summary.serviceAverage)}</dd>
          </div>
        </dl>
      </div>
      <ul className="grid content-center gap-2.5" aria-label="Reviews by star rating">
        {[5, 4, 3, 2, 1].map((star) => {
          const n = summary.distribution[star - 1];
          const pct = summary.count ? Math.round((n / summary.count) * 100) : 0;
          return (
            <li key={star} className="grid grid-cols-[3rem_1fr_4.5rem] items-center gap-3 text-sm">
              <span className="flex items-center gap-1 font-medium tabular-nums">
                {star} <Star aria-hidden className="text-warning size-3.5 fill-current" />
              </span>
              <span aria-hidden className="bg-muted h-2.5 overflow-hidden rounded-full">
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${(n / max) * 100}%`, backgroundImage: "var(--accent-gradient)" }}
                />
              </span>
              <span className="text-muted-foreground text-right text-xs tabular-nums">
                {n} <span className="text-muted-foreground/70">({pct}%)</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-9 items-center gap-1 rounded-full border px-3.5 text-sm font-medium transition-colors",
        active ? "bg-foreground text-background border-transparent" : "bg-card hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}

export function ReviewsView({
  base,
  summary,
  rows,
  hasMore,
  filter,
  limit,
  timeZone,
  googleReviewUrl,
  canEditSettings,
}: {
  base: string;
  summary: ReviewSummary;
  rows: ReviewRow[];
  hasMore: boolean;
  filter: ReviewFilter;
  limit: number;
  timeZone: string;
  googleReviewUrl: string | null;
  canEditSettings: boolean;
}) {
  const href = (next: Partial<ReviewFilter> & { limit?: number }) => {
    const f = { ...filter, ...next };
    const q = new URLSearchParams();
    if (f.rating) q.set("rating", String(f.rating));
    if (f.withComments) q.set("comments", "1");
    if (next.limit) q.set("show", String(next.limit));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const when = new Intl.DateTimeFormat("en-IN", { timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const filtered = filter.rating !== null || filter.withComments;

  return (
    <div className="grid gap-5">
      <SummaryCard summary={summary} />

      {googleReviewUrl ? (
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          After their review, guests are offered your Google review page.
          <a href={googleReviewUrl} target="_blank" rel="noopener noreferrer" className="text-foreground inline-flex items-center gap-1 font-medium underline underline-offset-2">
            Open it <ExternalLink className="size-3.5" />
          </a>
        </p>
      ) : (
        canEditSettings && (
          <p className="bg-muted/50 rounded-2xl px-4 py-3 text-sm">
            Add your Google review link in{" "}
            <Link href={`${base.replace(/\/reviews$/, "")}/settings`} className="font-medium underline underline-offset-2">
              Restaurant Settings → Operations
            </Link>{" "}
            so guests can also review you on Google.
          </p>
        )
      )}

      <nav aria-label="Filter reviews" className="flex flex-wrap gap-2">
        <FilterChip href={href({ rating: null })} active={filter.rating === null}>
          All
        </FilterChip>
        {[5, 4, 3, 2, 1].map((s) => (
          <FilterChip key={s} href={href({ rating: s })} active={filter.rating === s}>
            {s} <Star aria-hidden className="size-3.5 fill-current" />
          </FilterChip>
        ))}
        <span aria-hidden className="bg-border mx-1 w-px self-stretch" />
        <FilterChip href={href({ withComments: !filter.withComments })} active={filter.withComments}>
          <MessageSquareText className="size-3.5" /> With comments
        </FilterChip>
      </nav>

      {rows.length === 0 ? (
        <div className="bg-card text-muted-foreground rounded-3xl border border-dashed p-10 text-center text-sm">
          {summary.count === 0
            ? "No reviews yet. Guests are asked for one on their phone after their bill is paid."
            : filtered
              ? "No reviews match this filter."
              : "No reviews yet."}
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="bg-card shadow-elev-1 grid content-start gap-3 rounded-2xl border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid gap-1">
                  <Stars value={r.rating} label="Overall" />
                  <p className="text-muted-foreground text-xs">
                    {[
                      r.tableLabel ? tableTitle(r.tableLabel) : null,
                      r.orderNumber ? `Order #${r.orderNumber}` : null,
                      r.branchName,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <time dateTime={r.createdAt} className="text-muted-foreground text-xs tabular-nums">
                  {when.format(new Date(r.createdAt))}
                </time>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                {r.foodRating !== null && (
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Food</span> <Stars value={r.foodRating} size="sm" label="Food" />
                  </span>
                )}
                {r.serviceRating !== null && (
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Service</span> <Stars value={r.serviceRating} size="sm" label="Service" />
                  </span>
                )}
              </div>
              {r.comment ? (
                <blockquote className="bg-muted/50 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line">
                  {r.comment}
                </blockquote>
              ) : (
                <p className="text-muted-foreground text-xs italic">No comment</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {hasMore && (
        <div className="flex justify-center">
          <Button asChild variant="outline" className="rounded-full">
            <Link href={href({ limit: limit + 50 })} scroll={false}>
              Show more reviews
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
