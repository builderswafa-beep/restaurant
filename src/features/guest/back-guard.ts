"use client";

import { useEffect, useRef } from "react";

/**
 * Phone back-button handling for the guest menu, so it behaves like an app:
 *  - Back closes the open popup (dish, cart, orders, order animation) instead
 *    of leaving the page.
 *  - With nothing open, the first Back shows a hint and the second one leaves.
 *
 * It works by keeping one extra history entry for this same URL on top while
 * the guest is on the menu. Browsers only honour entries added after the person
 * has tapped the page, so the entry is added on a tap or when a popup opens.
 */

type Closer = { close: () => void };

const open: Closer[] = [];
let guarded = false;
let onIdleBack: (() => void) | null = null;
let installed = false;

function addGuard() {
  if (guarded || typeof window === "undefined") return;
  window.history.pushState(null, "", window.location.href);
  guarded = true;
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("popstate", () => {
    if (!guarded) return; // a back/forward that isn't ours
    guarded = false;
    const top = open.pop();
    if (top) {
      top.close();
      // Stay protected: the next Back closes the next popup or shows the hint.
      addGuard();
    } else {
      onIdleBack?.();
    }
  });
  const arm = () => addGuard();
  window.addEventListener("pointerdown", arm, { capture: true, passive: true });
  window.addEventListener("keydown", arm, { capture: true });
}

/** Call once on the guest menu. `onIdle` runs when Back is pressed with nothing open. */
export function useGuestBackGuard(onIdle: () => void) {
  const ref = useRef(onIdle);
  useEffect(() => {
    ref.current = onIdle;
  });
  useEffect(() => {
    install();
    onIdleBack = () => ref.current();
    return () => {
      onIdleBack = null;
    };
  }, []);
}

/** While `isOpen`, the phone's Back button calls `close` instead of leaving. */
export function useCloseOnBack(isOpen: boolean, close: () => void) {
  const ref = useRef(close);
  useEffect(() => {
    ref.current = close;
  });
  useEffect(() => {
    if (!isOpen) return;
    install();
    const entry: Closer = { close: () => ref.current() };
    open.push(entry);
    addGuard();
    return () => {
      const i = open.indexOf(entry);
      if (i >= 0) open.splice(i, 1);
    };
  }, [isOpen]);
}
