"use client";

import { useEffect } from "react";
import { playTone, type ToneKind } from "../chime";

/**
 * Plays a notification tone whenever any pop-up (toast) appears, on every page:
 * guest menu, dashboard, sign-in. The tone follows the pop-up's type: errors and
 * warnings get the low tone, successes the bright one, everything else the chime.
 */
export function ToastSound() {
  useEffect(() => {
    const seen = new WeakSet<Element>();
    const check = (el: Element) => {
      if (seen.has(el)) return;
      seen.add(el);
      const type = el.getAttribute("data-type");
      if (type === "loading") return;
      const kind: ToneKind = type === "error" || type === "warning" ? "error" : type === "success" ? "success" : "alert";
      playTone(kind);
    };
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[data-sonner-toast]")) check(node);
          node.querySelectorAll?.("[data-sonner-toast]").forEach(check);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
