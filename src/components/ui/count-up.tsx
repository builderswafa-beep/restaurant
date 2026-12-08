"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";

/**
 * Purely visual count-up for numeric KPI values.
 * Animates the displayed number on first mount while preserving exact formatting.
 */
export function CountUp({
  value,
  format,
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(prefersReduced ? value : 0);
  const prevRef = useRef(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      prevRef.current = value;
      return;
    }
    const controls = animate(prevRef.current, value, {
      duration: 0.75,
      ease: [0.22, 1, 0.36, 1],
      onUpdate(latest) {
        setDisplay(latest);
      },
      onComplete() {
        prevRef.current = value;
      },
    });
    return () => controls.stop();
  }, [value, prefersReduced]);

  const current = prefersReduced ? value : display;
  const rounded = Number.isInteger(value) ? Math.round(current) : current;
  return <>{format ? format(rounded) : rounded.toLocaleString()}</>;
}
