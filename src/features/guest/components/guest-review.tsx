"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Heart, Loader2, Star, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type FeedbackState = { eligible: boolean; submitted?: boolean; google_review_url?: string | null };

const STAR_WORDS = ["", "Poor", "Not great", "Good", "Very good", "Excellent"];

function StarRating({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-muted-foreground text-xs" aria-hidden>
          {STAR_WORDS[value]}
        </span>
      </div>
      <div role="radiogroup" aria-label={label} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
            onClick={() => onChange(n)}
            className="focus-visible:ring-ring/60 flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2"
          >
            <Star
              className={cn("size-7 transition-transform", n <= value && "scale-110")}
              style={
                n <= value
                  ? { color: "var(--brand)", fill: "var(--brand)" }
                  : { color: "color-mix(in oklch, var(--foreground) 30%, transparent)" }
              }
            />
          </button>
        ))}
      </div>
    </div>
  );
}

function GoogleReviewButton({ url }: { url: string }) {
  return (
    <Button asChild variant="outline" size="lg" className="h-12 w-full rounded-2xl font-semibold">
      <a href={url} target="_blank" rel="noopener noreferrer">
        <Star className="size-4" style={{ color: "#f4b400", fill: "#f4b400" }} />
        Review us on Google
        <ExternalLink className="text-muted-foreground size-3.5" />
      </a>
    </Button>
  );
}

/**
 * Google-first ask, used when the restaurant has set its Google review link:
 * guests go straight to Google's review form (Google doesn't allow embedding it).
 */
function GoogleReviewCard({
  url,
  restaurantName,
  onClose,
  onOpened,
}: {
  url: string;
  restaurantName: string;
  onClose: () => void;
  onOpened: () => void;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <section
      aria-labelledby="guest-review-title"
      className="glass shadow-elev-2 relative mx-4 mb-3 grid gap-4 rounded-3xl border p-5"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="text-muted-foreground hover:bg-muted absolute top-3 right-3 flex size-9 items-center justify-center rounded-full"
      >
        <X className="size-4" />
      </button>
      <div className="pr-8">
        <h2 id="guest-review-title" className="font-display text-lg font-bold tracking-tight">
          {opened ? "Thank you!" : "Your bill is settled. Enjoyed your meal?"}
        </h2>
        <p className="text-muted-foreground text-sm">
          {opened
            ? `Your Google review helps ${restaurantName} a lot.`
            : `Tell others about ${restaurantName} on Google. It takes less than a minute.`}
        </p>
      </div>
      <div className="flex justify-center gap-1" aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className="size-8" style={{ color: "#f4b400", fill: "#f4b400" }} />
        ))}
      </div>
      <Button
        asChild
        size="lg"
        className="h-12 w-full rounded-2xl font-semibold"
        style={{ background: "var(--brand)", color: "var(--brand-foreground)" }}
      >
        <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => {
            setOpened(true);
            onOpened();
          }}
        >
          Write a Google review
          <ExternalLink className="size-4" />
        </a>
      </Button>
    </section>
  );
}

/**
 * Shown once the table's bill is paid. With a Google review link set, guests are
 * sent straight to Google; otherwise they rate food and service for the
 * restaurant here. `checkKey` changes when payment may have happened.
 */
export function GuestReview({
  checkKey,
  restaurantName,
  onFinished,
}: {
  checkKey: string;
  restaurantName: string;
  /** The guest is done with the review card (closed it, went to Google, or sent a review). */
  onFinished?: () => void;
}) {
  const [state, setState] = useState<FeedbackState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [food, setFood] = useState(0);
  const [service, setService] = useState(0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/feedback", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: FeedbackState | null) => {
        if (!cancelled && data) setState(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [checkKey]);

  if (!state?.eligible || dismissed) return null;
  const googleUrl = state.google_review_url || null;
  const close = () => {
    setDismissed(true);
    onFinished?.();
  };
  if (googleUrl) return <GoogleReviewCard url={googleUrl} restaurantName={restaurantName} onClose={close} onOpened={() => onFinished?.()} />;
  if (state.submitted) return null;

  const submit = async () => {
    if (!food || sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/public/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ foodRating: food, serviceRating: service || null, comment: comment.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; google_review_url?: string | null };
      if (!res.ok) {
        toast.error(data.error ?? "Your review could not be sent. Please try again.");
        return;
      }
      setState({ eligible: true, submitted: true, google_review_url: data.google_review_url ?? googleUrl });
      onFinished?.();
    } catch {
      toast.error("No connection. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-labelledby="guest-review-title"
      className="glass shadow-elev-2 relative mx-4 mb-3 grid gap-4 rounded-3xl border p-5"
    >
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="text-muted-foreground hover:bg-muted absolute top-3 right-3 flex size-9 items-center justify-center rounded-full"
      >
        <X className="size-4" />
      </button>
      {state.submitted ? (
        <>
          <div className="flex items-start gap-3 pr-8">
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-2xl text-white"
              style={{ backgroundColor: "var(--brand)" }}
            >
              <Heart className="size-5" />
            </span>
            <div>
              <h2 id="guest-review-title" className="font-display text-lg font-bold tracking-tight">
                Thank you for your review!
              </h2>
              <p className="text-muted-foreground text-sm">
                Would you share it on Google too? It helps {restaurantName} a lot.
              </p>
            </div>
          </div>
          {googleUrl && <GoogleReviewButton url={googleUrl} />}
        </>
      ) : (
        <>
          <div className="pr-8">
            <h2 id="guest-review-title" className="font-display text-lg font-bold tracking-tight">
              Your bill is settled. How was everything?
            </h2>
            <p className="text-muted-foreground text-sm">Your review goes straight to {restaurantName}.</p>
          </div>
          <StarRating label="How was the food?" value={food} onChange={setFood} />
          <StarRating label="How was the service? (optional)" value={service} onChange={setService} />
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Anything to tell us? (optional)</span>
            <Textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={1000}
              rows={2}
              className="rounded-xl"
            />
          </label>
          <Button
            size="lg"
            className="h-12 rounded-2xl font-semibold"
            style={{ background: "var(--brand)", color: "var(--brand-foreground)" }}
            disabled={!food || sending}
            onClick={() => void submit()}
          >
            {sending && <Loader2 className="animate-spin" />}
            {food ? "Send review" : "Choose a food rating"}
          </Button>
          {googleUrl && (
            <p className="text-muted-foreground -mt-1 text-center text-xs">
              Or{" "}
              <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
                review us on Google
              </a>
            </p>
          )}
        </>
      )}
    </section>
  );
}
