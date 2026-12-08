"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";

export type CelebrationFood = { name: string; imageUrl: string | null };

const ANIMATION_URL = "/animations/order-placed.json";
/** Longest the screen stays up, even if the animation never reports completion. */
const MAX_MS = 10000;

type Player = typeof import("lottie-web/build/player/lottie_light").default;
let assets: Promise<[Player, unknown]> | null = null;

/**
 * Loads the light Lottie player (SVG only, never evaluates expressions) and the
 * animation once; later calls reuse them. Call early (e.g. when the cart opens)
 * so the animation is ready the moment the order is placed.
 */
export function prefetchOrderAnimation() {
  assets ??= Promise.all([
    import("lottie-web/build/player/lottie_light").then((m) => m.default),
    fetch(ANIMATION_URL).then((r) => {
      if (!r.ok) throw new Error("animation unavailable");
      return r.json() as Promise<unknown>;
    }),
  ]).catch((error) => {
    assets = null; // allow a retry next time
    throw error;
  });
  return assets;
}

/**
 * Full-screen "order sent" moment: the restaurant's order animation plays once,
 * then the screen closes itself (or on tap). Reduced motion shows the final frame.
 */
export function OrderCelebration({
  order,
  onDone,
}: {
  order: { number: string; foods: CelebrationFood[] } | null;
  onDone: () => void;
}) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!order) return;
    let cancelled = false;
    let anim: ReturnType<Player["loadAnimation"]> | null = null;
    const safety = window.setTimeout(onDone, MAX_MS);
    let short: number | undefined;

    prefetchOrderAnimation()
      .then(([lottie, data]) => {
        if (cancelled || !box.current) return;
        anim = lottie.loadAnimation({
          container: box.current,
          renderer: "svg",
          loop: false,
          autoplay: !reduce,
          animationData: structuredClone(data), // the player mutates its data
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        });
        if (reduce) {
          anim.goToAndStop(anim.totalFrames - 1, true);
          short = window.setTimeout(onDone, 2200);
        } else {
          anim.addEventListener("complete", () => window.setTimeout(onDone, 600));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        short = window.setTimeout(onDone, 2500);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(safety);
      window.clearTimeout(short);
      anim?.destroy();
      setFailed(false);
    };
  }, [order, onDone, reduce]);

  return (
    <AnimatePresence>
      {order && (
        <motion.div
          key={order.number}
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden bg-black/60 px-5 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
          onClick={onDone}
        >
          <motion.div
            className="relative aspect-[4/3] w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
            initial={{ scale: 0.92, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
          >
            <div ref={box} aria-hidden className="size-full" />
            {failed && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg">
                  <Check className="size-9" strokeWidth={3} />
                </span>
              </div>
            )}
          </motion.div>
          <motion.p
            className="font-display mt-5 text-center text-2xl font-bold text-white"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduce ? 0 : 0.3 }}
          >
            Order #{order.number} is in the kitchen!
          </motion.p>
          <motion.p
            className="mt-1 text-center text-sm text-white/80"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduce ? 0 : 0.5 }}
          >
            We&apos;ll let you know when it&apos;s ready. Tap to continue.
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
