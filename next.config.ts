import type { NextConfig } from "next";

type RemotePattern = { protocol: "https" | "http"; hostname: string; port: string; pathname: string; search: string };

/** Public Supabase Storage objects (menu photos, branding) may be optimised by next/image. */
function storagePatterns(): RemotePattern[] {
  const pathname = "/storage/v1/object/public/**";
  const patterns: RemotePattern[] = [{ protocol: "https", hostname: "*.supabase.co", port: "", pathname, search: "" }];
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      if (!url.hostname.endsWith(".supabase.co")) {
        patterns.push({ protocol: url.protocol === "http:" ? "http" : "https", hostname: url.hostname, port: url.port, pathname, search: "" });
      }
    } catch {
      // Invalid URL: the app shows the configuration screen instead.
    }
  }
  return patterns;
}

function buildCsp(): string {
  const supabaseOrigins = ["https://*.supabase.co", "wss://*.supabase.co"];
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      const wsProtocol = url.protocol === "http:" ? "ws:" : "wss:";
      supabaseOrigins.push(url.origin, `${wsProtocol}//${url.host}`);
    } catch {
      // Invalid URL: fallback to wildcard supabase.co.
    }
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Next.js hydration + model-viewer Draco/KTX2 WASM decoders from gstatic + payment checkouts.
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://www.gstatic.com https://checkout.razorpay.com https://js.stripe.com",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabaseOrigins.filter((o) => o.startsWith("http")).join(" ")}`,
    "font-src 'self' data:",
    `connect-src 'self' blob: data: ${supabaseOrigins.join(" ")} https://www.gstatic.com https://api.razorpay.com https://lumberjack.razorpay.com https://api.stripe.com`,
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://js.stripe.com https://checkout.stripe.com",
    "worker-src 'self' blob:",
    // Notification tones are generated in the browser as blob: audio clips.
    "media-src 'self' blob: data:",
    "object-src 'none'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: { remotePatterns: storagePatterns() },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: buildCsp() },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
