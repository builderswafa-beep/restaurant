"use client";

import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";

export type CelebrationFood = { name: string; imageUrl: string | null };

const BURST = ["🍛", "🍜", "🥘", "🍲", "🥗", "🍢", "🧆", "🍰", "🥤", "🌶️", "🍚", "🫓"];

/**
 * Full-screen "order sent" moment: the dishes the guest ordered fly into a
 * steaming bowl, food bursts out, and a check mark confirms the order number.
 * Closes itself after a few seconds or on tap. Honors reduced-motion settings.
 */
export function OrderCelebration({
  order,
  onDone,
}: {
  order: { number: string; foods: CelebrationFood[] } | null;
  onDone: () => void;
}) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!order) return;
    const t = window.setTimeout(onDone, reduce ? 2200 : 3600);
    return () => window.clearTimeout(t);
  }, [order, onDone, reduce]);

  const foods = order?.foods.slice(0, 5) ?? [];

  return (
    <AnimatePresence>
      {order && (
        <motion.div
          key={order.number}
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-hidden bg-black/60 px-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
          onClick={onDone}
        >
          {/* Food confetti falling from the top */}
          {!reduce &&
            BURST.map((emoji, i) => (
              <motion.span
                key={i}
                aria-hidden
                className="pointer-events-none absolute top-0 text-3xl select-none"
                style={{ left: `${(i * 83) % 100}%` }}
                initial={{ y: -60, rotate: 0, opacity: 0 }}
                animate={{ y: "110vh", rotate: (i % 2 ? 1 : -1) * 220, opacity: [0, 1, 1, 0.9] }}
                transition={{ delay: 0.9 + (i % 6) * 0.12, duration: 2.4 + (i % 4) * 0.3, ease: "easeIn" }}
              >
                {emoji}
              </motion.span>
            ))}

          <div className="relative flex h-64 w-72 items-end justify-center">
            {/* Dishes flying into the bowl */}
            {foods.map((f, i) => {
              const side = i % 2 === 0 ? -1 : 1;
              const startX = side * (140 + i * 18);
              return (
                <motion.div
                  key={`${f.name}-${i}`}
                  aria-hidden
                  className="absolute bottom-16 left-1/2 -ml-8 size-16 overflow-hidden rounded-full border-2 border-white/80 bg-white shadow-lg"
                  initial={reduce ? { opacity: 0 } : { x: startX, y: -170 - i * 10, scale: 1.1, opacity: 0, rotate: side * -40 }}
                  animate={
                    reduce
                      ? { opacity: 0 }
                      : {
                          x: [startX, startX * 0.4, (i - (foods.length - 1) / 2) * 14],
                          y: [-170 - i * 10, -210, 0],
                          scale: [1.1, 1, 0.55],
                          opacity: [0, 1, 1, 0],
                          rotate: [side * -40, 0, side * 20],
                        }
                  }
                  transition={{ delay: 0.1 + i * 0.16, duration: 0.9, ease: "easeInOut", times: [0, 0.45, 1] }}
                >
                  {f.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.imageUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center text-3xl">{BURST[i % BURST.length]}</span>
                  )}
                </motion.div>
              );
            })}

            {/* Steam */}
            {!reduce &&
              [0, 1, 2].map((i) => (
                <motion.svg
                  key={i}
                  aria-hidden
                  viewBox="0 0 20 60"
                  className="absolute bottom-[112px] h-14 w-5 text-white/70"
                  style={{ left: `calc(50% + ${(i - 1) * 26 - 10}px)` }}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: [0, 0.9, 0], y: [10, -30] }}
                  transition={{ delay: 0.9 + i * 0.25, duration: 1.6, repeat: 1, ease: "easeOut" }}
                >
                  <path d="M10 58c-8-10 8-16 0-28s8-16 0-28" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </motion.svg>
              ))}

            {/* Bowl */}
            <motion.svg
              aria-hidden
              viewBox="0 0 200 110"
              className="relative w-56 drop-shadow-xl"
              initial={reduce ? false : { y: 40, opacity: 0, scale: 0.8 }}
              animate={reduce ? undefined : { y: 0, opacity: 1, scale: [0.8, 1, 1.06, 1] }}
              transition={{ duration: 1.3, times: [0, 0.35, 0.8, 1] }}
            >
              <ellipse cx="100" cy="22" rx="92" ry="16" fill="#f6c453" />
              <ellipse cx="70" cy="18" rx="22" ry="7" fill="#e8743b" />
              <ellipse cx="118" cy="20" rx="18" ry="6" fill="#7cb342" />
              <ellipse cx="140" cy="16" rx="12" ry="5" fill="#d84315" />
              <path d="M6 22h188c0 46-42 80-94 80S6 68 6 22z" fill="var(--brand, #e2733f)" />
              <path d="M6 22h188c0 6-1 11-2 16H8c-1-5-2-10-2-16z" fill="#000" opacity=".12" />
              <rect x="70" y="100" width="60" height="8" rx="4" fill="var(--brand, #e2733f)" opacity=".85" />
            </motion.svg>
          </div>

          {/* Check mark and message */}
          <motion.div
            className="mt-6 flex size-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg"
            initial={{ scale: 0, rotate: -90 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ delay: reduce ? 0 : 1.05, type: "spring", stiffness: 260, damping: 14 }}
          >
            <Check className="size-9" strokeWidth={3} />
          </motion.div>
          <motion.p
            className="font-display mt-4 text-center text-2xl font-bold text-white"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduce ? 0 : 1.2 }}
          >
            Order #{order.number} is in the kitchen!
          </motion.p>
          <motion.p
            className="mt-1 text-center text-sm text-white/80"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduce ? 0 : 1.4 }}
          >
            We&apos;ll let you know when it&apos;s ready. Tap to continue.
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
