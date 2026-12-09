import type { LucideIcon } from "lucide-react";
import type { ElementKind, PlanElement, TableShape } from "../floor-plan";

/**
 * Photo-style top-down drawing of the restaurant floor: wood floor, furniture,
 * rooms and plants. Pure SVG so it scales, stays sharp and follows live data.
 */

/** Status colours used on the Tables page (cards, plan and legend). */
export const SCENE_STATUS: Record<string, { color: string; group: string }> = {
  available: { color: "#22c55e", group: "Available" },
  occupied: { color: "#f97316", group: "Occupied / Served" },
  ordering: { color: "#f97316", group: "Occupied / Served" },
  served: { color: "#f97316", group: "Occupied / Served" },
  preparing: { color: "#3b82f6", group: "Preparing / Food ready" },
  food_ready: { color: "#3b82f6", group: "Preparing / Food ready" },
  bill_requested: { color: "#eab308", group: "Bill / Payment" },
  payment_pending: { color: "#eab308", group: "Bill / Payment" },
  reserved: { color: "#a855f7", group: "Reserved / Cleaning" },
  cleaning: { color: "#a855f7", group: "Reserved / Cleaning" },
  disabled: { color: "#6b7280", group: "Disabled" },
};
export const SCENE_LEGEND = [
  { label: "Available", color: "#22c55e" },
  { label: "Occupied / Served", color: "#f97316" },
  { label: "Preparing / Food ready", color: "#3b82f6" },
  { label: "Bill / Payment", color: "#eab308" },
  { label: "Reserved / Cleaning", color: "#a855f7" },
];

export function SceneDefs() {
  return (
    <defs>
      {/* Herringbone oak */}
      <pattern id="sc-wood" width={88} height={44} patternUnits="userSpaceOnUse">
        <polygon points="0,0 88,0 44,22" fill="#9c6a3c" />
        <polygon points="0,0 44,22 44,44 0,22" fill="#a8723f" />
        <polygon points="44,22 88,0 88,22 44,44" fill="#96633a" />
        <polygon points="0,22 44,44 0,44" fill="#b07c4a" />
        <polygon points="44,44 88,22 88,44" fill="#8d5c33" />
        <path d="M0 0 L44 22 L88 0 M0 22 L44 44 L88 22 M44 22 L44 44 M22 11 L22 33 M66 11 L66 33" fill="none" stroke="#4a2c16" strokeOpacity={0.4} strokeWidth={1} />
      </pattern>
      <linearGradient id="sc-sheen" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#fff" stopOpacity={0.08} />
        <stop offset="50%" stopColor="#fff" stopOpacity={0} />
        <stop offset="100%" stopColor="#000" stopOpacity={0.12} />
      </linearGradient>
      <radialGradient id="sc-vignette" cx="50%" cy="45%" r="75%">
        <stop offset="60%" stopColor="#000" stopOpacity={0} />
        <stop offset="100%" stopColor="#000" stopOpacity={0.4} />
      </radialGradient>
      <linearGradient id="sc-led" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fbbf24" stopOpacity={0.55} />
        <stop offset="100%" stopColor="#fbbf24" stopOpacity={0} />
      </linearGradient>
      {/* Brushed steel tiles (kitchen) */}
      <pattern id="sc-steel" width={22} height={22} patternUnits="userSpaceOnUse">
        <rect width={22} height={22} fill="#b9bec6" />
        <rect width={21} height={21} fill="#c9cdd3" />
        <path d="M0 21.5 H22 M21.5 0 V22" stroke="#8d939c" strokeWidth={1} />
      </pattern>
      {/* Dark stone tiles (restrooms, storage) */}
      <pattern id="sc-stone" width={18} height={18} patternUnits="userSpaceOnUse">
        <rect width={18} height={18} fill="#2b2f36" />
        <path d="M0 17.5 H18 M17.5 0 V18" stroke="#3b4049" strokeWidth={1} />
      </pattern>
      <linearGradient id="sc-tabletop" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#d4a36e" />
        <stop offset="45%" stopColor="#b07b45" />
        <stop offset="100%" stopColor="#825328" />
      </linearGradient>
      <linearGradient id="sc-chair-seat" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#b4b8c0" />
        <stop offset="100%" stopColor="#7a808b" />
      </linearGradient>
      <linearGradient id="sc-chair-back" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#6b7280" />
        <stop offset="100%" stopColor="#4b5563" />
      </linearGradient>
      <linearGradient id="sc-counter" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#7a4f2b" />
        <stop offset="50%" stopColor="#9a6a3c" />
        <stop offset="100%" stopColor="#7a4f2b" />
      </linearGradient>
      <linearGradient id="sc-marble" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#f5f5f4" />
        <stop offset="100%" stopColor="#d6d3d1" />
      </linearGradient>
      <radialGradient id="sc-leaf" cx="35%" cy="35%" r="70%">
        <stop offset="0%" stopColor="#4ade80" />
        <stop offset="100%" stopColor="#166534" />
      </radialGradient>
      <filter id="sc-shadow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx={0} dy={5} stdDeviation={5} floodColor="#000" floodOpacity={0.45} />
      </filter>
      <filter id="sc-blur" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation={10} />
      </filter>
    </defs>
  );
}

/**
 * Where each room sits in /images/floor-plan-room.jpg, as fractions of the photo.
 * The live view pins those rooms' labels (and service-flow targets) here so they
 * match the picture, whatever position the room has in the saved layout.
 */
const PHOTO_ROOMS: Partial<Record<ElementKind, { x: number; y: number; w: number; h: number }>> = {
  kitchen: { x: 0.742, y: 0.06, w: 0.228, h: 0.36 },
  restroom: { x: 0.664, y: 0.576, w: 0.114, h: 0.27 },
  waiter_station: { x: 0.821, y: 0.576, w: 0.122, h: 0.257 },
  cashier: { x: 0.371, y: 0.703, w: 0.15, h: 0.143 },
  entrance: { x: 0.175, y: 0.735, w: 0.077, h: 0.209 },
};

/** Moves the first room of each photographed kind onto its spot in the backdrop photo. */
export function pinToPhoto(elements: PlanElement[], view: { x: number; y: number; w: number; h: number }): PlanElement[] {
  const used = new Set<ElementKind>();
  return elements.map((el) => {
    const spot = PHOTO_ROOMS[el.kind];
    if (!spot || used.has(el.kind)) return el;
    used.add(el.kind);
    return {
      ...el,
      x: view.x + spot.x * view.w,
      y: view.y + spot.y * view.h,
      width: spot.w * view.w,
      height: spot.h * view.h,
      rotation: 0,
    };
  });
}

/** Photorealistic top-down room background for the visible floor plan. */
export function SceneRoom({ x, y, w, h, decor }: { x: number; y: number; w: number; h: number; decor: boolean }) {
  return (
    <g aria-hidden>
      <rect x={x - 4000} y={y - 4000} width={w + 8000} height={h + 8000} fill="#0c0c10" />
      <image
        href="/images/floor-plan-room.jpg"
        x={x}
        y={y}
        width={w}
        height={h}
        preserveAspectRatio="none"
        opacity={decor ? 1 : 0.55}
      />
    </g>
  );
}

/** Leafy cluster seen from above. */
export function Foliage({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const leaves = 7;
  return (
    <g aria-hidden>
      <circle cx={cx} cy={cy + 3} r={r} fill="#000" opacity={0.3} filter="url(#sc-blur)" />
      {Array.from({ length: leaves }, (_, i) => {
        const a = (i / leaves) * 360;
        return (
          <ellipse
            key={i}
            cx={cx}
            cy={cy - r * 0.45}
            rx={r * 0.32}
            ry={r * 0.62}
            fill="url(#sc-leaf)"
            transform={`rotate(${a} ${cx} ${cy})`}
          />
        );
      })}
      <circle cx={cx} cy={cy} r={r * 0.3} fill="#22c55e" />
    </g>
  );
}

/** Dark glass name tag used for rooms and tables. */
export function ScenePill({
  cx,
  cy,
  text,
  Icon,
  size = 14,
}: {
  cx: number;
  cy: number;
  text: string;
  Icon?: LucideIcon;
  size?: number;
}) {
  const w = Math.max(44, text.length * size * 0.58 + 24);
  const h = Icon ? size * 3.4 : size * 2;
  return (
    <g>
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={8} fill="#111114" fillOpacity={0.78} stroke="#fff" strokeOpacity={0.12} />
      {Icon && <Icon x={cx - size * 0.75} y={cy - h / 2 + size * 0.45} width={size * 1.5} height={size * 1.5} color="#fff" aria-hidden />}
      <text
        x={cx}
        y={Icon ? cy + h / 2 - size * 0.95 : cy}
        textAnchor="middle"
        dominantBaseline="central"
        fill="#fff"
        style={{ fontSize: size, fontWeight: 600 }}
      >
        {text}
      </text>
    </g>
  );
}

/** Rooms and counters drawn as furniture (in live mode, room zones use the photorealistic backdrop). */
export function SceneElement({ el, Icon, live = false }: { el: PlanElement; Icon?: LucideIcon; live?: boolean }) {
  const { x, y, width: w, height: h } = el;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const name = el.label;
  const pill = name ? <ScenePill cx={cx} cy={cy} text={name} Icon={h >= 90 && w >= 90 ? Icon : undefined} size={Math.min(15, Math.max(11, Math.min(w, h) / 6))} /> : null;
  const kind: ElementKind = el.kind;

  if (live) {
    if (kind === "wall" || kind === "window") return <g />;
    if (kind === "kitchen" || kind === "restroom" || kind === "waiter_station" || kind === "entrance" || kind === "exit") {
      return pill ?? <g />;
    }
    if (kind === "cashier") {
      return name ? <ScenePill cx={cx} cy={y + h - 12} text={name} size={Math.min(15, Math.max(11, w / 12))} /> : <g />;
    }
  }

  switch (kind) {
    case "wall":
      return <rect x={x} y={y} width={w} height={h} fill="#1c1c20" stroke="#000" strokeOpacity={0.4} />;
    case "window":
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="#7dd3fc" fillOpacity={0.35} stroke="#bae6fd" strokeOpacity={0.7} strokeWidth={1.5} />
          {w >= h ? <line x1={x} y1={cy} x2={x + w} y2={cy} stroke="#e0f2fe" strokeOpacity={0.8} /> : <line x1={cx} y1={y} x2={cx} y2={y + h} stroke="#e0f2fe" strokeOpacity={0.8} />}
        </g>
      );
    case "plant":
      return <Foliage cx={cx} cy={cy} r={Math.min(w, h) / 2} />;
    case "label":
      return name ? <ScenePill cx={cx} cy={cy} text={name} size={15} /> : <g />;
    case "kitchen": {
      const strip = Math.min(26, Math.min(w, h) * 0.16);
      const burners = Math.max(1, Math.floor((w - strip * 2) / 34));
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="url(#sc-steel)" />
          <rect x={x} y={y} width={w} height={h} fill="none" stroke="#1c1c20" strokeWidth={6} />
          <rect x={x + 3} y={y + 3} width={w - 6} height={strip} fill="#2a2d33" />
          <rect x={x + w - strip - 3} y={y + 3} width={strip} height={h - 6} fill="#2a2d33" />
          {Array.from({ length: burners }, (_, i) => (
            <g key={i}>
              <circle cx={x + 22 + i * 34} cy={y + 3 + strip / 2} r={strip * 0.32} fill="none" stroke="#9ca3af" strokeWidth={2} />
              <circle cx={x + 22 + i * 34} cy={y + 3 + strip / 2} r={strip * 0.12} fill="#9ca3af" />
            </g>
          ))}
          <rect x={x + w - strip + 1} y={y + h * 0.55} width={strip - 8} height={Math.min(40, h * 0.25)} rx={4} fill="#d1d5db" stroke="#6b7280" />
          {pill}
        </g>
      );
    }
    case "restroom":
    case "storage":
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="url(#sc-stone)" />
          <rect x={x} y={y} width={w} height={h} fill="none" stroke="#1c1c20" strokeWidth={6} />
          {kind === "storage" &&
            Array.from({ length: Math.max(1, Math.floor(h / 26)) }, (_, i) => (
              <rect key={i} x={x + 6} y={y + 8 + i * 26} width={w - 12} height={6} fill="#57534e" />
            ))}
          {pill}
        </g>
      );
    case "cashier": {
      const ch = Math.max(18, h * 0.55);
      return (
        <g>
          <rect x={x} y={y + h - ch} width={w} height={ch} rx={6} fill="url(#sc-marble)" filter="url(#sc-shadow)" />
          <path d={`M${x + w * 0.15} ${y + h - ch + 6} q ${w * 0.2} ${ch * 0.3} ${w * 0.5} ${ch * 0.1}`} fill="none" stroke="#a8a29e" strokeOpacity={0.6} />
          <rect x={cx - 18} y={y + h - ch - 4} width={36} height={22} rx={3} fill="#111827" stroke="#374151" />
          <rect x={cx - 16} y={y + h - ch - 2} width={32} height={15} fill="#1f2937" />
          {name && <ScenePill cx={cx} cy={y + h - 12} text={name} size={Math.min(15, Math.max(11, w / 12))} />}
        </g>
      );
    }
    case "bar":
    case "waiter_station": {
      const ch = Math.max(16, h * 0.5);
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="#000" fillOpacity={0.18} rx={6} />
          <rect x={x + 4} y={y + 4} width={w - 8} height={ch} rx={5} fill="url(#sc-counter)" filter="url(#sc-shadow)" />
          <rect x={x + 4} y={y + 4} width={w - 8} height={3} fill="#fbbf24" opacity={0.6} />
          {kind === "bar" &&
            Array.from({ length: Math.max(1, Math.floor((w - 10) / 34)) }, (_, i) => (
              <circle key={i} cx={x + 22 + i * 34} cy={y + ch + 18} r={8} fill="#3f3f46" stroke="#71717a" />
            ))}
          {pill}
        </g>
      );
    }
    case "entrance":
    case "exit":
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="#141417" />
          <rect x={x + 6} y={y + 6} width={w - 12} height={h - 12} fill="#262629" stroke="#3f3f46" />
          <line x1={x} y1={y} x2={x} y2={y + h} stroke="#d4d4d8" strokeWidth={3} />
          <line x1={x + w} y1={y} x2={x + w} y2={y + h} stroke="#d4d4d8" strokeWidth={3} />
          {pill}
        </g>
      );
    case "stairs":
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="#27272a" />
          {Array.from({ length: Math.max(2, Math.floor(h / 14)) }, (_, i) => (
            <rect key={i} x={x} y={y + i * 14} width={w} height={7} fill="#3f3f46" />
          ))}
          {pill}
        </g>
      );
  }
}

/** Chair positions around a table, with the direction each chair faces. */
export function chairSpots(shape: TableShape, w: number, h: number, seats: number) {
  const n = Math.min(seats, 12);
  const spots: { x: number; y: number }[] = [];
  if (shape === "round") {
    const r = w / 2 + 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      spots.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r });
    }
  } else {
    const ends = shape === "rectangle" ? Math.min(2, Math.max(0, n - 4)) : n > 4 ? Math.min(2, n - 4) : 0;
    const sides = n - ends;
    const top = Math.ceil(sides / 2);
    const bottom = sides - top;
    for (let i = 0; i < top; i++) spots.push({ x: (w * (i + 1)) / (top + 1), y: -12 });
    for (let i = 0; i < bottom; i++) spots.push({ x: (w * (i + 1)) / (bottom + 1), y: h + 12 });
    if (ends >= 1) spots.push({ x: -12, y: h / 2 });
    if (ends >= 2) spots.push({ x: w + 12, y: h / 2 });
  }
  return spots.map((s) => ({ ...s, angle: (Math.atan2(s.y - h / 2, s.x - w / 2) * 180) / Math.PI }));
}

/** Wooden table with upholstered chairs and place settings, tinted by status. */
export function SceneTable({
  shape,
  w,
  h,
  seats,
  status,
  label,
  live,
}: {
  shape: TableShape;
  w: number;
  h: number;
  seats: number;
  status: string;
  label: string;
  live: boolean;
}) {
  const color = (SCENE_STATUS[status] ?? SCENE_STATUS.available).color;
  const busy = status !== "available" && status !== "disabled";
  const spots = chairSpots(shape, w, h, seats);
  const top =
    shape === "round" ? (
      <circle cx={w / 2} cy={h / 2} r={w / 2} />
    ) : (
      <rect width={w} height={h} rx={6} />
    );
  return (
    <g>
      {live && (
        <g filter="url(#sc-blur)" opacity={busy ? 0.85 : 0.24}>
          {shape === "round" ? <circle cx={w / 2} cy={h / 2} r={w / 2 + 10} fill={color} /> : <rect x={-10} y={-10} width={w + 20} height={h + 20} rx={12} fill={color} />}
        </g>
      )}
      {spots.map((s, i) => (
        <g key={i} transform={`translate(${s.x} ${s.y}) rotate(${s.angle - 90})`} filter="url(#sc-shadow)">
          <rect x={-10} y={-7} width={20} height={15} rx={5} fill="url(#sc-chair-seat)" stroke="#3f3f46" strokeWidth={0.7} />
          <rect x={-11} y={5} width={22} height={6} rx={3} fill="url(#sc-chair-back)" stroke="#27272a" strokeWidth={0.7} />
        </g>
      ))}
      <g filter="url(#sc-shadow)">
        <g fill="url(#sc-tabletop)" stroke="#4a2c12" strokeWidth={1.6}>
          {top}
        </g>
        {shape === "round" ? (
          <circle cx={w / 2} cy={h / 2} r={w / 2 - 2} fill="none" stroke="#f3d5a5" strokeOpacity={0.28} strokeWidth={1} />
        ) : (
          <rect x={2} y={2} width={w - 4} height={h - 4} rx={4.5} fill="none" stroke="#f3d5a5" strokeOpacity={0.28} strokeWidth={1} />
        )}
      </g>
      {/* Wood plank seams */}
      <g opacity={0.22} stroke="#4a2c12" strokeWidth={1}>
        {shape === "round"
          ? [0.35, 0.5, 0.65].map((k) => <line key={k} x1={w * 0.2} y1={h * k} x2={w * 0.8} y2={h * k} />)
          : [0.22, 0.4, 0.58, 0.76].map((k) => <line key={k} x1={4} y1={h * k} x2={w - 4} y2={h * k + 1.5} />)}
      </g>
      {busy && live && (
        <g fill={color} fillOpacity={0.48} stroke={color} strokeWidth={1.5}>
          {top}
        </g>
      )}
      {/* Place settings + cutlery */}
      {spots.map((s, i) => {
        const dx = w / 2 - s.x;
        const dy = h / 2 - s.y;
        const len = Math.hypot(dx, dy) || 1;
        const px = s.x + (dx / len) * 23;
        const py = s.y + (dy / len) * 23;
        return (
          <g key={i}>
            <circle cx={px} cy={py + 1} r={6.8} fill="#000" opacity={0.2} />
            <circle cx={px} cy={py} r={6.5} fill="#fafaf9" />
            <circle cx={px} cy={py} r={4} fill="none" stroke="#a8a29e" strokeWidth={0.9} />
          </g>
        );
      })}
      {/* Small centerpiece plant */}
      <g opacity={0.92}>
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <ellipse key={a} cx={w / 2} cy={h / 2 - 5} rx={2.5} ry={4.8} fill="url(#sc-leaf)" transform={`rotate(${a} ${w / 2} ${h / 2})`} />
        ))}
        <circle cx={w / 2} cy={h / 2} r={2.4} fill="#15803d" />
      </g>
      <rect x={w / 2 - 18} y={h / 2 - 11} width={36} height={22} rx={6} fill="#111114" fillOpacity={0.86} stroke="#fff" strokeOpacity={0.18} />
      <text x={w / 2} y={h / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" style={{ fontSize: 13, fontWeight: 700 }}>
        {label}
      </text>
    </g>
  );
}
