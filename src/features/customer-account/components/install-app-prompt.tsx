"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "dineos-install-dismissed";
const DISMISS_DAYS = 14;

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone/iPad Safari has no install button: show the Share → Add to Home Screen steps instead. */
function iosNeedsHint(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && !isStandalone() && !dismissedRecently();
}

const noop = () => () => {};

/**
 * Asks the customer to add this page to their home screen. Android/desktop Chrome and
 * Edge get a one-tap Install button; iPhone shows how to do it from the Share menu.
 * Hidden once installed, and for two weeks after "Not now".
 */
export function InstallAppPrompt({ name }: { name: string }) {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [closed, setClosed] = useState(false);
  const iosHint = useSyncExternalStore(noop, iosNeedsHint, () => false);

  useEffect(() => {
    function onPrompt(e: Event) {
      e.preventDefault();
      if (!isStandalone() && !dismissedRecently()) setInstallEvent(e as InstallEvent);
    }
    function onInstalled() {
      setInstallEvent(null);
      setClosed(true);
    }
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (closed || (!installEvent && !iosHint)) return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: just hide it for now.
    }
    setClosed(true);
  }

  return (
    <div role="region" aria-label="Add to home screen" className="bg-card relative flex items-start gap-3 rounded-2xl border p-4 shadow-sm">
      <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl">
        <Download className="size-5" aria-hidden />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="text-sm font-semibold">Add {name} to your home screen</p>
        {installEvent ? (
          <>
            <p className="text-muted-foreground text-xs">Open your points, wallet and scratch card in one tap, like an app.</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button
                size="sm"
                className="rounded-xl"
                onClick={async () => {
                  await installEvent.prompt();
                  const { outcome } = await installEvent.userChoice;
                  setInstallEvent(null);
                  if (outcome === "dismissed") dismiss();
                  else setClosed(true);
                }}
              >
                Add to home screen
              </Button>
              <Button size="sm" variant="ghost" onClick={dismiss}>
                Not now
              </Button>
            </div>
          </>
        ) : (
          <p className="text-muted-foreground text-xs leading-relaxed">
            Tap <Share className="inline size-3.5 align-text-bottom" aria-label="Share" /> Share at the bottom of Safari, then choose{" "}
            <span className="text-foreground font-medium">Add to Home Screen</span>.
          </p>
        )}
      </div>
      <button type="button" onClick={dismiss} aria-label="Close" className="text-muted-foreground hover:text-foreground -m-1 p-1">
        <X className="size-4" />
      </button>
    </div>
  );
}
