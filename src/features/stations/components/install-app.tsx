"use client";

import { useSyncExternalStore } from "react";
import { CheckCircle2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// The browser offers the install once per page load, often before any component is ready:
// listen from the moment this file loads and keep the offer here.
let offer: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer = e as InstallEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    offer = null;
    installed = true;
    changed();
  });
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

type InstallState = "app" | "installed" | "ready" | "manual";

function read(): InstallState {
  const inApp =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (inApp) return "app";
  if (installed) return "installed";
  return offer ? "ready" : "manual";
}

/**
 * app: this window is the installed app. installed: just installed from this page.
 * ready: one tap installs it. manual: the browser needs the person to use its menu.
 */
export function useInstallState(): InstallState | null {
  return useSyncExternalStore<InstallState | null>(subscribe, read, () => null);
}

/** Shows the browser's own install window. False when it isn't available. */
export async function promptInstall(): Promise<boolean> {
  const event = offer;
  if (!event) return false;
  offer = null; // An offer can only be used once.
  await event.prompt();
  await event.userChoice;
  changed();
  return true;
}

const STEPS = [
  { device: "Windows, Mac or Chromebook", steps: "In Chrome or Edge, click the install icon at the right end of the address bar, then Install." },
  { device: "Android phone or tablet", steps: "In Chrome, tap the ⋮ menu, then Add to Home screen or Install app." },
  { device: "iPhone or iPad", steps: "In Safari, tap Share, then Add to Home Screen. Sign in once more inside the app." },
];

export function InstallSteps() {
  return (
    <dl className="divide-y text-sm">
      {STEPS.map((s) => (
        <div key={s.device} className="grid gap-0.5 py-3 first:pt-0 last:pb-0">
          <dt className="font-medium">{s.device}</dt>
          <dd className="text-muted-foreground">{s.steps}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Install button for this device, or the steps when the browser has no button to offer. */
export function InstallHere() {
  const state = useInstallState();
  if (state === "app" || state === "installed") {
    return (
      <p className="flex items-center gap-2 text-sm">
        <CheckCircle2 className="text-success size-4 shrink-0" aria-hidden />
        {state === "app" ? "You are using the installed app." : "Installed. Open Dinezoq POS from your home screen or Start menu."}
      </p>
    );
  }
  if (state === "ready") {
    return (
      <Button size="lg" className="w-full sm:w-auto" onClick={() => void promptInstall()}>
        <Download /> Install on this device
      </Button>
    );
  }
  return null;
}

/** Sign-in page: offers the app without getting in the way of signing in. */
export function InstallOnSignIn() {
  const state = useInstallState();
  if (state === null || state === "app") return null;
  return (
    <div className="grid gap-3 border-t pt-5">
      <InstallHere />
      {state === "manual" && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Install Dinezoq POS on this device</summary>
          <div className="pt-3">
            <InstallSteps />
          </div>
        </details>
      )}
    </div>
  );
}
