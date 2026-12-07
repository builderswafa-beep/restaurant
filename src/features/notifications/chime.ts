"use client";

import { SOUND_KEY } from "./shared";

/**
 * Notification tone for pop-up alerts (staff dashboard and guest menu).
 *
 * Browsers, iOS Safari in particular, only allow sound after the person has
 * touched or clicked the page, so the audio engine is unlocked on the first
 * interaction. On phones that support it, the alert also vibrates.
 */
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

if (typeof window !== "undefined") {
  const unlock = () => {
    const c = context();
    if (c && c.state === "suspended") void c.resume();
    // Play a silent blip so iOS treats audio as user-started.
    if (c) {
      const g = c.createGain();
      g.gain.value = 0;
      const o = c.createOscillator();
      o.connect(g).connect(c.destination);
      o.start();
      o.stop(c.currentTime + 0.01);
    }
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

export type ToneKind = "alert" | "success" | "error";

const TONES: Record<ToneKind, number[]> = {
  alert: [880, 1175], // rising two-note chime
  success: [784, 988, 1319], // bright three-note
  error: [523, 392], // falling two-note
};

export function isSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function playTone(kind: ToneKind = "alert") {
  if (!isSoundOn()) return;
  try {
    navigator.vibrate?.(kind === "error" ? [120, 80, 120] : [90, 60, 90]);
  } catch {
    // Vibration is optional.
  }
  try {
    const c = context();
    if (!c) return;
    if (c.state === "suspended") void c.resume();
    const t = c.currentTime + 0.02;
    TONES[kind].forEach((freq, i) => {
      const start = t + i * 0.15;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain).connect(c.destination);
      osc.start(start);
      osc.stop(start + 0.37);
    });
  } catch {
    // Sound is a nice-to-have; the pop-up still shows.
  }
}
