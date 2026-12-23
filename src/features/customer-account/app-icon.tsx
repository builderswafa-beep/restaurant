import { ImageResponse } from "next/og";
import { LOGO_BROWN, LOGO_CREAM, LOGO_D, LOGO_D_SIZE } from "@/components/brand/logo-paths";

const SIZES = new Set([180, 192, 512]);

/** A square home-screen icon: the first letter on the brand colour (PNG). */
export function appIconResponse(letter: string, background: string, sizeParam: string | null): Response {
  const size = SIZES.has(Number(sizeParam)) ? Number(sizeParam) : 192;
  const bg = /^#[0-9a-fA-F]{3,8}$/.test(background) ? background : "#c2410c";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: bg,
          color: "#ffffff",
          fontSize: Math.round(size * 0.5),
          fontWeight: 700,
        }}
      >
        {letter.slice(0, 1).toUpperCase() || "D"}
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}

/** The Dinezoq home-screen icon: the "D" and chef's hat of the logo on its cream background (PNG). */
export function dinezoqIconResponse(
  sizeParam: string | null,
  { background = LOGO_CREAM, ink = LOGO_BROWN }: { background?: string; ink?: string } = {},
): Response {
  const size = SIZES.has(Number(sizeParam)) ? Number(sizeParam) : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background }}>
        <svg width={size * 0.44} height={size * 0.66} viewBox={`0 0 ${LOGO_D_SIZE.width} ${LOGO_D_SIZE.height}`}>
          <path d={LOGO_D} fill={ink} fillRule="evenodd" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}

/** Web app manifest for a page installed on the home screen. */
export function manifestResponse(m: {
  id?: string;
  name: string;
  shortName: string;
  startUrl: string;
  scope: string;
  iconBase: string;
  theme: string;
  background?: string;
  shortcuts?: { name: string; url: string }[];
}): Response {
  const theme = /^#[0-9a-fA-F]{3,8}$/.test(m.theme) ? m.theme : "#c2410c";
  const icons = [192, 512].flatMap((s) => [
    { src: `${m.iconBase}?size=${s}`, sizes: `${s}x${s}`, type: "image/png", purpose: "any" },
    { src: `${m.iconBase}?size=${s}`, sizes: `${s}x${s}`, type: "image/png", purpose: "maskable" },
  ]);
  return new Response(
    JSON.stringify({
      id: m.id,
      name: m.name,
      short_name: m.shortName,
      start_url: m.startUrl,
      scope: m.scope,
      display: "standalone",
      background_color: m.background ?? "#fdfcfa",
      theme_color: theme,
      icons,
      shortcuts: m.shortcuts,
    }),
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } },
  );
}
