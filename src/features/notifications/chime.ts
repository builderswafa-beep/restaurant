"use client";

import { SOUND_KEY } from "./shared";

/**
 * Notification tones for pop-up alerts (staff dashboard and guest menu).
 *
 * Tones are short WAV clips generated in the browser and played through <audio>
 * elements. Unlike the Web Audio API, media playback is not silenced by the
 * iPhone ring/silent switch. Browsers only allow sound after the person has
 * touched or clicked the page, so each clip is unlocked on the first interaction.
 */
export type ToneKind = "alert" | "success" | "error";

const NOTES: Record<ToneKind, number[]> = {
  alert: [880, 1175], // rising two-note chime
  success: [784, 988, 1319], // bright three-note
  error: [523, 392], // falling two-note
};

/** 16-bit mono WAV of the notes, each with a soft attack and decay. */
function wav(notes: number[]): string {
  const rate = 22050;
  const noteLen = 0.16;
  const tail = 0.22;
  const total = Math.ceil(rate * (noteLen * notes.length + tail));
  const data = new Int16Array(total);
  notes.forEach((freq, n) => {
    const start = Math.floor(n * noteLen * rate);
    const len = Math.floor((noteLen + tail) * rate);
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.01) * Math.exp(-t * 9);
      const s = Math.sin(2 * Math.PI * freq * t) * env * 0.5;
      data[start + i] = Math.max(-32767, Math.min(32767, data[start + i] + s * 32767));
    }
  });
  const buf = new ArrayBuffer(44 + data.byteLength);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + data.byteLength, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, data.byteLength, true);
  new Int16Array(buf, 44).set(data);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

let players: Record<ToneKind, HTMLAudioElement> | null = null;
let unlocked = false;

function getPlayers() {
  if (typeof window === "undefined") return null;
  players ??= {
    alert: new Audio(wav(NOTES.alert)),
    success: new Audio(wav(NOTES.success)),
    error: new Audio(wav(NOTES.error)),
  };
  return players;
}

if (typeof window !== "undefined") {
  const unlock = () => {
    if (unlocked) return;
    const p = getPlayers();
    if (!p) return;
    unlocked = true;
    // A muted play inside the tap lets later plays happen without a tap.
    for (const el of Object.values(p)) {
      el.muted = true;
      el.play()
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        })
        .catch(() => {
          el.muted = false;
          unlocked = false;
        });
    }
  };
  for (const evt of ["pointerdown", "touchend", "keydown"] as const) {
    window.addEventListener(evt, unlock, { capture: true, passive: true });
  }
}

export function isSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

let lastPlayed = 0;

export function playTone(kind: ToneKind = "alert") {
  if (!isSoundOn()) return;
  // Several pop-ups at once make one sound, not a burst.
  const now = Date.now();
  if (now - lastPlayed < 400) return;
  lastPlayed = now;
  try {
    navigator.vibrate?.(kind === "error" ? [120, 80, 120] : [90, 60, 90]);
  } catch {
    // Vibration is optional (not supported on iPhone).
  }
  const el = getPlayers()?.[kind];
  if (!el) return;
  try {
    el.muted = false;
    el.volume = 1;
    el.currentTime = 0;
    void el.play().catch(() => {
      // Blocked until the person taps the page once; the pop-up still shows.
    });
  } catch {
    // Sound is a nice-to-have.
  }
}
