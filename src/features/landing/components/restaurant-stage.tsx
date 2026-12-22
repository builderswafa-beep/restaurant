"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Stage } from "../scene/stage";

/**
 * The 3D restaurant behind the landing page. Scroll position drives it: every
 * [data-stop] section is one camera stop. The page is complete without it, so
 * a browser with no WebGL (or a failed download) keeps the still photo.
 */
export function RestaurantStage({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = root.current;
    const view = canvas.current;
    if (!el || !view) return;
    let stage: Stage | undefined;
    let gone = false;

    const position = () => {
      const middle = window.innerHeight / 2;
      const centres = [...el.querySelectorAll<HTMLElement>("[data-stop]")].map((s) => {
        const r = s.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      // The hero counts from the top of the page, however short the screen.
      centres[0] = Math.min(centres[0], middle - window.scrollY);
      const next = centres.findIndex((c) => c > middle);
      if (next === -1) return centres.length - 1;
      if (next === 0) return 0;
      return next - 1 + (middle - centres[next - 1]) / (centres[next] - centres[next - 1]);
    };
    const onScroll = () => stage?.go(position());
    const isDark = () => document.documentElement.classList.contains("dark");
    const themeWatcher = new MutationObserver(() => stage?.setAlwaysNight(isDark()));

    void (async () => {
      try {
        const { createStage } = await import("../scene/stage");
        if (gone) return;
        stage = createStage(view, {
          still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          alwaysNight: isDark(),
          onDark: (dark) => el.classList.toggle("dark", dark),
          onReady: () => view.setAttribute("data-ready", "true"),
        });
        stage.go(position());
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      } catch {
        // No WebGL: the text page stands on its own.
      }
    })();

    return () => {
      gone = true;
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      themeWatcher.disconnect();
      stage?.dispose();
    };
  }, []);

  return (
    <div ref={root} className="landing text-foreground relative isolate">
      <div aria-hidden="true" className="landing-still" />
      <canvas ref={canvas} aria-hidden="true" className="landing-canvas" />
      {children}
    </div>
  );
}
