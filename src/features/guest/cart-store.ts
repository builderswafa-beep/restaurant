"use client";

import { useCallback, useSyncExternalStore } from "react";
import { parseStoredCart, type CartLine } from "./cart";

/** Cart persisted in localStorage per table, read through useSyncExternalStore (server snapshot: empty). */
const EVENT = "dineos:cart";
const EMPTY: CartLine[] = [];
const cache = new Map<string, { raw: string | null; value: CartLine[] }>();

function read(key: string): CartLine[] {
  const raw = window.localStorage.getItem(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  const value = parseStoredCart(raw);
  cache.set(key, { raw, value });
  return value;
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useCart(tableToken: string) {
  const key = `dineos-cart:${tableToken}`;
  const cart = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => EMPTY,
  );
  const update = useCallback(
    (fn: (cart: CartLine[]) => CartLine[]) => {
      const next = fn(read(key));
      if (next.length) window.localStorage.setItem(key, JSON.stringify(next));
      else window.localStorage.removeItem(key);
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [cart, update] as const;
}
