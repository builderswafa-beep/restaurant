"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { Box, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Subset of the <model-viewer> element API used here. */
export type ModelViewerElement = HTMLElement & {
  toBlob(options?: {
    mimeType?: string;
    qualityArgument?: number;
    idealAspect?: boolean;
  }): Promise<Blob>;
  canActivateAR: boolean;
  activateAR(): Promise<void>;
};

type ModelViewerAttributes = React.HTMLAttributes<HTMLElement> & {
  key?: React.Key;
  ref?: Ref<HTMLElement>;
  src?: string;
  "ios-src"?: string;
  poster?: string;
  alt?: string;
  ar?: boolean;
  "ar-modes"?: string;
  "ar-scale"?: string;
  "camera-controls"?: boolean;
  "auto-rotate"?: boolean;
  "touch-action"?: string;
  "shadow-intensity"?: string;
  orientation?: string;
  scale?: string;
  loading?: "auto" | "lazy" | "eager";
  reveal?: "auto" | "manual";
  "interaction-prompt"?: string;
};

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "model-viewer": ModelViewerAttributes;
    }
  }
}

export type ModelSource = {
  glbUrl: string;
  usdzUrl: string | null;
  posterUrl: string | null;
  scale: number;
  rotation: { x: number; y: number; z: number };
  arEnabled: boolean;
};

let loader: Promise<unknown> | null = null;
/** The web component is large (three.js); load it only when a model is actually shown. */
function loadModelViewer() {
  loader ??= import("@google/model-viewer");
  return loader;
}

export function ModelViewer({
  model,
  alt,
  className,
  autoRotate = true,
  onElement,
}: {
  model: ModelSource;
  alt: string;
  className?: string;
  autoRotate?: boolean;
  onElement?: (el: ModelViewerElement | null) => void;
}) {
  const [state, setState] = useState<
    "loading-lib" | "loading" | "ready" | "error"
  >("loading-lib");
  const [progress, setProgress] = useState(0);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let alive = true;
    loadModelViewer().then(
      () => alive && setState((s) => (s === "loading-lib" ? "loading" : s)),
      () => alive && setState("error"),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onLoad = () => setState("ready");
    const onError = () => setState("error");
    const onProgress = (e: Event) =>
      setProgress(
        (e as CustomEvent<{ totalProgress: number }>).detail.totalProgress,
      );
    el.addEventListener("load", onLoad);
    el.addEventListener("error", onError);
    el.addEventListener("progress", onProgress);
    return () => {
      el.removeEventListener("load", onLoad);
      el.removeEventListener("error", onError);
      el.removeEventListener("progress", onProgress);
    };
  }, [model.glbUrl]);

  const s = model.scale;
  return (
    <div
      className={cn(
        "bg-muted/40 relative overflow-hidden rounded-lg",
        className,
      )}
    >
      {state === "error" ? (
        <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm">
          <Box className="size-8" aria-hidden />
          This 3D model could not be loaded.
        </div>
      ) : (
        <>
          <model-viewer
            ref={(el: HTMLElement | null) => {
              ref.current = el;
              onElement?.(el as ModelViewerElement | null);
            }}
            key={model.glbUrl}
            src={model.glbUrl}
            ios-src={
              model.arEnabled && model.usdzUrl ? model.usdzUrl : undefined
            }
            poster={model.posterUrl ?? undefined}
            alt={alt}
            ar={model.arEnabled}
            ar-modes="webxr scene-viewer quick-look"
            ar-scale="fixed"
            camera-controls
            auto-rotate={autoRotate}
            touch-action="pan-y"
            shadow-intensity="1"
            interaction-prompt="auto"
            orientation={`${model.rotation.z}deg ${model.rotation.x}deg ${model.rotation.y}deg`}
            scale={`${s} ${s} ${s}`}
            loading="eager"
            style={{
              width: "100%",
              height: "100%",
              backgroundColor: "transparent",
            }}
          />
          {state !== "ready" && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 p-3 text-xs"
              role="status"
            >
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Loading 3D model
              {progress > 0 && progress < 1
                ? ` · ${Math.round(progress * 100)}%`
                : "…"}
            </div>
          )}
        </>
      )}
    </div>
  );
}
