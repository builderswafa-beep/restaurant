import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Chef's hand hanging from a sleeve, drawn for Dinezoq. Pure SVG + CSS, so it
 * also works in server-rendered fallbacks. `fist` curls the fingers.
 */
export function ChefHand({ fist = false, className }: { fist?: boolean; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (n: string) => `url(#${id}${n})`;
  // Knuckle x, knuckle y, finger length, width. Little finger first.
  const fingers = [
    [43, 226, 25, 17],
    [59, 231, 33, 19],
    [78, 232, 35, 19.5],
    [97, 227, 29, 19],
  ] as const;
  return (
    <svg viewBox="0 0 150 290" aria-hidden="true" data-fist={fist} className={cn("chef-hand overflow-visible", className)}>
      <defs>
        <linearGradient id={`${id}arm`} x1="0" x2="1">
          <stop offset="0" stopColor="#c4704f" />
          <stop offset=".22" stopColor="#e59a78" />
          <stop offset=".5" stopColor="#f6bd9f" />
          <stop offset=".8" stopColor="#e49a79" />
          <stop offset="1" stopColor="#b9623f" />
        </linearGradient>
        <radialGradient id={`${id}palm`} cx=".45" cy=".35" r=".75">
          <stop offset="0" stopColor="#f9c6aa" />
          <stop offset=".55" stopColor="#eba684" />
          <stop offset="1" stopColor="#c06a48" />
        </radialGradient>
        <linearGradient id={`${id}fin`} x1="0" x2="1">
          <stop offset="0" stopColor="#cf7e5c" />
          <stop offset=".42" stopColor="#f8c3a6" />
          <stop offset="1" stopColor="#cc7a57" />
        </linearGradient>
        <linearGradient id={`${id}tip`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".35" stopColor="#b3583a" stopOpacity="0" />
          <stop offset="1" stopColor="#a94e30" stopOpacity=".55" />
        </linearGradient>
        <linearGradient id={`${id}cuff`} x1="0" x2="1">
          <stop offset="0" stopColor="#c9c7bf" />
          <stop offset=".3" stopColor="#fbfaf6" />
          <stop offset=".62" stopColor="#ffffff" />
          <stop offset="1" stopColor="#bdbbb2" />
        </linearGradient>
      </defs>
      {/* Forearm, slightly tapered into the wrist */}
      <path d="M44 100 C44 140 48 160 47 178 L103 178 C102 160 106 140 106 100 Z" fill={u("arm")} />
      {/* Thumb behind the palm when open */}
      <g className="chef-thumb">
        <path d="M98 192 C112 196 121 207 124 222 C126 232 116 237 110 229 C104 220 98 216 92 214 Z" fill={u("fin")} />
        <path d="M117 222 C121 223 123 227 121.500 230.500 C118 232 114.500 229 114 225 Z" fill="#fde0d0" opacity=".85" />
      </g>
      <path d="M47 172 C38 186 32 204 34 222 C36 240 52 246 72 246 C94 246 107 240 109 222 C110 204 108 188 103 172 Z" fill={u("palm")} />
      {fingers.map(([x, y, len, w], i) => (
        <g key={i} className="chef-finger" style={{ transformOrigin: `${x}px ${y - 4}px` }}>
          <rect x={x - w / 2} y={y - 10} width={w} height={len + 12} rx={w / 2} fill={u("fin")} />
          <rect x={x - w / 2} y={y - 10} width={w} height={len + 12} rx={w / 2} fill={u("tip")} />
        </g>
      ))}
      {/* Soft knuckle dimples */}
      <g fill="none" stroke="#b05c3c" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round">
        <path d="M39 219 q5 -4 9 0" />
        <path d="M55 223 q5 -4 9 0" />
        <path d="M74 224 q5 -4 9 0" />
        <path d="M93 219 q5 -4 9 0" />
      </g>
      <path d="M58 184 C52 194 50 203 51 210" fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth="5" strokeLinecap="round" />
      {/* Chef's jacket: white sleeve, turned-back cuff, one terracotta stripe */}
      <path d="M36 -260 L114 -260 L113 112 L37 112 Z" fill={u("cuff")} />
      <path d="M31 88 Q75 100 119 88 L118 130 Q75 143 32 130 Z" fill={u("cuff")} />
      <path d="M31 88 Q75 100 119 88" fill="none" stroke="#232320" strokeOpacity=".16" strokeWidth="1.500" />
      <path d="M32 119 Q75 132 118 119 L118 124.500 Q75 137.500 32 124.500 Z" fill="#c74314" />
      <path d="M34 131 Q75 144 116 131 L114 138 Q75 150 36 138 Z" fill="#7d3a22" opacity=".28" />
    </svg>
  );
}
