"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const SEEN_KEY = "dineos-snow-seen";
const FLAKES = 36;
const DURATION_MS = 7000;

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

// Fixed layout so every render matches: position, size, speed, delay, drift.
const flakes = Array.from({ length: FLAKES }, (_, i) => {
  const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280;
  return {
    left: r(1) * 100,
    size: 8 + r(2) * 14,
    duration: 4 + r(3) * 3,
    delay: r(4) * 2.5,
    drift: (r(5) - 0.5) * 80,
    glyph: i % 3 === 0 ? "❅" : i % 3 === 1 ? "❄" : "•",
    opacity: 0.55 + r(6) * 0.45,
  };
});

/**
 * Light snow falls once when a customer opens their page during the Christmas
 * season. Shown once per visit, never blocks taps, skipped for reduced motion.
 */
export function SeasonSnowfall() {
  const start = useSyncExternalStore(noop, shouldSnow, () => false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!start) return;
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Private mode: it may snow again on the next visit.
    }
    const t = window.setTimeout(() => setDone(true), DURATION_MS + 2500);
    return () => window.clearTimeout(t);
  }, [start]);

  if (!start || done) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <style>{`
        @keyframes dineos-snow {
          0% { transform: translate3d(0, -10vh, 0) rotate(0deg); opacity: 0; }
          10% { opacity: var(--o); }
          85% { opacity: var(--o); }
          100% { transform: translate3d(var(--drift), 105vh, 0) rotate(240deg); opacity: 0; }
        }
      `}</style>
      {flakes.map((f, i) => (
        <span
          key={i}
          className="absolute top-0 text-sky-400 drop-shadow-[0_0_3px_rgba(255,255,255,0.9)] select-none dark:text-white"
          style={{
            left: `${f.left}%`,
            fontSize: f.size,
            ["--o" as string]: f.opacity,
            ["--drift" as string]: `${f.drift}px`,
            opacity: 0,
            animation: `dineos-snow ${f.duration}s linear ${f.delay}s 1 forwards`,
          }}
        >
          {f.glyph}
        </span>
      ))}
    </div>
  );
}
