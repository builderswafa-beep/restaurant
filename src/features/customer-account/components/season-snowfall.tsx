"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const SEEN_KEY = "dineos-snow-seen";
const FLAKES = 48;
/** How long new flakes keep starting; each then falls the full screen. */
const SPAWN_SECONDS = 5;
const TOTAL_MS = 14_000;

/** Christmas season: 1 December to 6 January. */
function inSeason(d = new Date()): boolean {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}

function shouldSnow(): boolean {
  if (!inSeason() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    return sessionStorage.getItem(SEEN_KEY) !== "1";
  } catch {
    return true;
  }
}

const noop = () => () => {};

// Fixed layout so every render matches: position, size, fall time, start, sway.
const flakes = Array.from({ length: FLAKES }, (_, i) => {
  const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280;
  const near = r(2) > 0.7; // a few bigger, faster flakes feel closer
  return {
    left: r(1) * 100,
    size: near ? 16 + r(3) * 10 : 7 + r(3) * 8,
    fall: near ? 6 + r(4) * 2 : 8 + r(4) * 4,
    delay: r(5) * SPAWN_SECONDS,
    sway: 12 + r(6) * 26,
    swayTime: 2.5 + r(7) * 2.5,
    glyph: near ? (i % 2 ? "❄" : "❅") : "●",
    opacity: near ? 0.95 : 0.55 + r(8) * 0.35,
    blur: near ? 0 : r(9) > 0.6 ? 1 : 0,
  };
});

/**
 * Snow drifts down from the top of the screen when a customer opens their page
 * during the Christmas season: once per visit, never blocks taps, skipped when
 * the phone asks for reduced motion.
 */
export function SeasonSnowfall() {
  const start = useSyncExternalStore(noop, shouldSnow, () => false);
  const [phase, setPhase] = useState<"on" | "fading" | "done">("on");

  useEffect(() => {
    if (!start) return;
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Private mode: it may snow again on the next visit.
    }
    const fade = window.setTimeout(() => setPhase("fading"), TOTAL_MS - 1500);
    const end = window.setTimeout(() => setPhase("done"), TOTAL_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(end);
    };
  }, [start]);

  if (!start || phase === "done") return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden transition-opacity duration-[1500ms]"
      style={{ opacity: phase === "fading" ? 0 : 1 }}
    >
      <style>{`
        @keyframes dineos-snow-fall {
          from { transform: translate3d(0, -40px, 0); }
          to { transform: translate3d(0, calc(100dvh + 40px), 0); }
        }
        @keyframes dineos-snow-sway {
          from { transform: translate3d(calc(var(--sway) * -1), 0, 0) rotate(-20deg); }
          to { transform: translate3d(var(--sway), 0, 0) rotate(20deg); }
        }
      `}</style>
      {flakes.map((f, i) => (
        <span
          key={i}
          className="absolute top-0 will-change-transform"
          style={{
            left: `${f.left}%`,
            transform: "translate3d(0, -40px, 0)",
            animation: `dineos-snow-fall ${f.fall}s linear ${f.delay}s 1 forwards`,
          }}
        >
          <span
            className="block leading-none text-sky-100 select-none dark:text-white"
            style={{
              fontSize: f.size,
              opacity: f.opacity,
              filter: `drop-shadow(0 0 3px rgba(56, 189, 248, 0.75))${f.blur ? " blur(1px)" : ""}`,
              ["--sway" as string]: `${f.sway}px`,
              animation: `dineos-snow-sway ${f.swayTime}s ease-in-out ${-f.delay}s infinite alternate`,
            }}
          >
            {f.glyph}
          </span>
        </span>
      ))}
    </div>
  );
}
