"use client";

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { animate, motion, useMotionValue, useReducedMotion, useTransform, type AnimationPlaybackControls } from "motion/react";
import { ChefHand } from "./chef-hand";
import { ClothFolds } from "./cloth-folds";

/** Room that opens above the page for the hand. */
const GAP = 148;
/** Quick loads never show the hand. */
const SHOW_AFTER_MS = 220;
const PULL_TRIGGER = 84;

type Signal = { begin: () => void; end: () => void };
const StageContext = createContext<Signal | null>(null);

/** Put inside a loading fallback: the hand waits while it is mounted, then pulls the page up. */
export function PageLoadSignal() {
  const stage = useContext(StageContext);
  useEffect(() => {
    if (!stage) return;
    stage.begin();
    return stage.end;
  }, [stage]);
  return null;
}

/**
 * Loader for the dashboard: the page drops, a chef's hand swings in the gap
 * while data loads, then grips the page like cloth and yanks it back up.
 * Content is never hidden or blocked: it is usable as soon as it arrives.
 * On phones, pulling down from the top refreshes the page the same way.
 */
export function GrabStage({ children }: { children: ReactNode }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<"idle" | "wait" | "grab">("idle");
  const [refreshing, startRefresh] = useTransition();
  const content = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const gap = useMotionValue(0);
  const handY = useMotionValue(-300);
  const swing = useMotionValue(0);
  const folds = useMotionValue(0);
  const foldScale = useTransform(folds, [0, 1], [0.55, 1]);

  const running = useRef<AnimationPlaybackControls[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const loads = useRef(0);
  const shown = useRef(false);

  const halt = useCallback(() => {
    running.current.forEach((a) => a.stop());
    running.current = [];
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);

  const drop = useCallback(() => {
    halt();
    shown.current = true;
    setPhase("wait");
    folds.set(0);
    running.current = [
      animate(gap, GAP, { type: "spring", stiffness: 210, damping: 20 }),
      animate(handY, 0, { type: "spring", stiffness: 170, damping: 15 }),
      animate(swing, [swing.get(), 17, -17, 17], {
        duration: 2.1, times: [0, 0.2, 0.6, 1], ease: "easeInOut", repeat: Infinity, repeatType: "mirror",
      }),
    ];
  }, [folds, gap, halt, handY, swing]);

  /** Sections trail behind the pull one after another, like cloth going taut. */
  const settle = useCallback(() => {
    const page = content.current?.firstElementChild;
    const parts = page && page.children.length > 2 ? page.children : content.current?.children;
    [...(parts ?? [])].slice(0, 8).forEach((el, i) => {
      if (getComputedStyle(el).position === "fixed") return;
      const lag = 16 + i * 13;
      el.animate(
        [
          { translate: "0 0" },
          { translate: `0 ${lag}px`, offset: 0.26, easing: "ease-out" },
          { translate: "0 -7px", offset: 0.62, easing: "ease-in-out" },
          { translate: "0 2px", offset: 0.82, easing: "ease-in-out" },
          { translate: "0 0" },
        ],
        { duration: 720 + i * 35, easing: "ease-out" },
      );
    });
  }, []);

  const yank = useCallback(() => {
    if (!shown.current) return;
    shown.current = false;
    halt();
    setPhase("grab");
    running.current = [
      animate(swing, 0, { duration: 0.16, ease: "easeOut" }),
      animate(handY, 46, { duration: 0.22, ease: "easeOut" }),
      animate(folds, 1, { duration: 0.24, delay: 0.12, ease: "easeOut" }),
    ];
    later(() => {
      settle();
      running.current = [
        animate(handY, -300, { duration: 0.46, ease: [0.5, 0, 0.75, 0.4] }),
        animate(gap, 0, { type: "spring", stiffness: 190, damping: 19, delay: 0.06 }),
        animate(folds, 0, { duration: 0.5, delay: 0.22, ease: "easeIn" }),
      ];
    }, 360);
    later(() => setPhase("idle"), 1250);
  }, [folds, gap, halt, handY, later, settle, swing]);

  const signal = useMemo<Signal>(
    () => ({
      begin: () => {
        loads.current += 1;
        if (reduce || shown.current || loads.current > 1) return;
        later(() => loads.current > 0 && drop(), SHOW_AFTER_MS);
      },
      end: () => {
        loads.current = Math.max(0, loads.current - 1);
        // Wait a tick: one fallback may hand over to the next.
        if (loads.current === 0) setTimeout(() => loads.current === 0 && yank(), 30);
      },
    }),
    [drop, later, reduce, yank],
  );

  useEffect(() => halt, [halt]);

  // The refresh started by a pull has finished.
  const wasRefreshing = useRef(false);
  useEffect(() => {
    if (wasRefreshing.current && !refreshing) {
      const t = setTimeout(yank, 700); // long enough to read as one swing
      wasRefreshing.current = false;
      return () => clearTimeout(t);
    }
    wasRefreshing.current = refreshing;
  }, [refreshing, yank]);

  // Pull to refresh (touch only, from the very top of the page).
  useEffect(() => {
    const el = root.current;
    if (!el || reduce) return;
    let startY: number | null = null;
    let startX = 0;
    let pulling = false;

    const blocked = (target: EventTarget | null) => {
      for (let n = target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        if (n.scrollTop > 0 || n.matches("input, textarea, select, canvas, [role=slider], [draggable=true]")) return true;
      }
      return false;
    };
    const down = (e: TouchEvent) => {
      const free = window.scrollY <= 0 && e.touches.length === 1 && !shown.current && !blocked(e.target);
      startY = free ? e.touches[0].clientY : null;
      startX = e.touches[0].clientX;
      pulling = false;
    };
    const move = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      if (!pulling) {
        if (dy < 0 || Math.abs(e.touches[0].clientX - startX) > Math.abs(dy)) startY = null;
        if (startY === null || dy < 8) return;
        pulling = true;
        halt();
        folds.set(0);
        swing.set(0);
        setPhase("wait");
      }
      if (e.cancelable) e.preventDefault();
      const pull = GAP * (1 - Math.exp(-dy / 170));
      gap.set(pull);
      handY.set(-300 + 300 * Math.min(1, pull / (GAP * 0.72)));
    };
    const up = () => {
      if (!pulling) return;
      pulling = false;
      startY = null;
      if (gap.get() >= PULL_TRIGGER) {
        drop();
        startRefresh(() => router.refresh());
        return;
      }
      running.current = [
        animate(gap, 0, { type: "spring", stiffness: 260, damping: 28 }),
        animate(handY, -300, { duration: 0.25 }),
      ];
      later(() => setPhase("idle"), 400);
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", up);
    return () => {
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
    };
  }, [drop, folds, gap, halt, handY, later, reduce, router, swing]);

  return (
    <StageContext.Provider value={signal}>
      <div ref={root} className="relative flow-root">
        {phase !== "idle" && (
          // Starts at the header's lower edge (cancels the page's top padding) and clips the hand there.
          <div aria-hidden="true" className="pointer-events-none absolute -inset-x-4 -top-8 bottom-0 z-20 sm:-inset-x-6 lg:-inset-x-10 lg:-top-10 overflow-hidden print:hidden">
            <motion.div style={{ y: gap }} className="absolute top-0 left-1/2 -ml-[30rem] w-[60rem]">
              <motion.div style={{ opacity: folds, scale: foldScale }} className="origin-top">
                <ClothFolds className="w-full" />
              </motion.div>
            </motion.div>
            <motion.div style={{ y: handY, rotate: swing }} className="absolute -top-28 left-1/2 -ml-[66px] w-[132px] origin-[50%_0%]">
              <ChefHand fist={phase === "grab"} className="w-full drop-shadow-[0_14px_10px_rgb(35_35_32/0.22)]" />
            </motion.div>
          </div>
        )}
        {/* Margin, not transform: a transform would break fixed-position children. */}
        <motion.div ref={content} style={{ marginTop: gap }}>
          {children}
        </motion.div>
        {refreshing && <span role="status" className="sr-only">Refreshing</span>}
      </div>
    </StageContext.Provider>
  );
}
