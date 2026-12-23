"use client";

import { useEffect } from "react";
import { posAppPaths } from "../pos-app";

/**
 * Makes the page installable as this restaurant's staff app. The tags are added in the
 * browser because these pages stream in: tags that arrive late stay in <body>, where
 * browsers ignore a manifest.
 */
export function PosAppHead({ slug }: { slug: string }) {
  useEffect(() => {
    const app = posAppPaths(slug);
    const tags = [
      Object.assign(document.createElement("link"), { rel: "manifest", href: app.manifest }),
      Object.assign(document.createElement("link"), { rel: "apple-touch-icon", href: `${app.icon}?size=180` }),
      Object.assign(document.createElement("meta"), { name: "apple-mobile-web-app-capable", content: "yes" }),
      Object.assign(document.createElement("meta"), { name: "apple-mobile-web-app-title", content: "Dinezoq POS" }),
    ];
    document.head.append(...tags);
    return () => tags.forEach((t) => t.remove());
  }, [slug]);
  return null;
}
