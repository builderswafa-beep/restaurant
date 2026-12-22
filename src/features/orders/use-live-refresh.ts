"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { authorizeRealtime, getSupabaseBrowserClient, uniqueTopic } from "@/lib/supabase/client";

export type LiveStatus = "connecting" | "live" | "reconnecting";

/**
 * Keeps a server-rendered staff screen current. Postgres Changes (RLS-filtered
 * per user) trigger a debounced router.refresh(); the page re-reads
 * authoritative state from the database. Polling and refresh-on-reconnect /
 * on-focus reconcile anything missed while the socket was down.
 */
export function useLiveRefresh(branchId: string | null, tables: readonly string[], pollMs = 30000): LiveStatus {
  const router = useRouter();
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const timer = useRef<number | null>(null);
  const tableKey = tables.join(",");

  useEffect(() => {
    if (!branchId) return;
    const schedule = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => router.refresh(), 250);
    };
    const supabase = getSupabaseBrowserClient();
    let channel = supabase.channel(uniqueTopic(`staff:${branchId}:${tableKey}`));
    for (const table of tableKey.split(",")) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `branch_id=eq.${branchId}` }, schedule);
    }
    let stopped = false;
    let wasDown = false;
    const onStatus = (s: string) => {
      if (stopped) return;
      if (s === "SUBSCRIBED") {
        setStatus("live");
        if (wasDown) schedule(); // reconcile events missed while disconnected
        wasDown = false;
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
        wasDown = true;
        setStatus("reconnecting");
      }
    };
    void authorizeRealtime()
      .catch(() => {}) // the channel reports the failure and keeps retrying
      .then(() => {
        if (!stopped) channel.subscribe(onStatus);
      });
    const onWake = () => document.visibilityState === "visible" && schedule();
    window.addEventListener("online", schedule);
    document.addEventListener("visibilitychange", onWake);
    const poll = window.setInterval(schedule, pollMs);
    return () => {
      stopped = true;
      void supabase.removeChannel(channel);
      window.removeEventListener("online", schedule);
      document.removeEventListener("visibilitychange", onWake);
      window.clearInterval(poll);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [branchId, tableKey, pollMs, router]);

  return status;
}

// Shared ticking clock for elapsed-time labels (0 during server render).
let now = 0;
const listeners = new Set<() => void>();
let ticker: number | null = null;
function subscribeClock(cb: () => void) {
  listeners.add(cb);
  if (ticker === null) {
    now = Date.now();
    ticker = window.setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 15000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && ticker !== null) {
      window.clearInterval(ticker);
      ticker = null;
    }
  };
}

export function useNow(): number {
  return useSyncExternalStore(subscribeClock, () => now, () => 0);
}

export function minutesSince(iso: string, nowMs: number): number | null {
  return nowMs ? Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 60000)) : null;
}
