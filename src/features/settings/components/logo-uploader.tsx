"use client";

import { useRef, useState, useTransition } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRANDING_BUCKET, isLocalStorageUrl } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { removeRestaurantLogoAction, setRestaurantLogoAction } from "../actions";

const MAX_EDGE = 512;
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp";

/** Shrinks to at most 512px and re-encodes as WebP (keeps transparency, strips EXIF/location data). */
async function prepareLogo(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/webp", 0.9),
  );
}

export function LogoUploader({
  slug,
  restaurantId,
  restaurantName,
  logoUrl,
  canEdit,
}: {
  slug: string;
  restaurantId: string;
  restaurantName: string;
  logoUrl: string | null;
  canEdit: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = uploading || pending;

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      toast.error("Use a PNG, JPEG or WebP image.");
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      toast.error("The image is larger than 10 MB.");
      return;
    }
    setUploading(true);
    try {
      let blob: Blob;
      try {
        blob = await prepareLogo(file);
      } catch {
        toast.error("That file could not be read as an image.");
        return;
      }
      const path = `${restaurantId}/logo/${crypto.randomUUID()}.webp`;
      const { error } = await getSupabaseBrowserClient()
        .storage.from(BRANDING_BUCKET)
        .upload(path, blob, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
      if (error) {
        toast.error("Upload failed. Check your connection and try again.");
        return;
      }
      const result = await setRestaurantLogoAction(slug, path);
      if (result.ok) toast.success(result.message ?? "Logo updated.");
      else toast.error(result.error);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  const remove = () =>
    startTransition(async () => {
      const r = await removeRestaurantLogoAction(slug);
      if (r.ok) toast.success(r.message ?? "Logo removed.");
      else toast.error(r.error);
    });

  return (
    <section aria-labelledby="logo-heading" className="bg-card shadow-elev-1 ring-border/60 mb-6 rounded-3xl p-5 ring-1">
      <div className="flex flex-wrap items-center gap-5">
        <div className="bg-muted ring-border/70 relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-full ring-1">
          {logoUrl ? (
            <Image
              src={logoUrl}
              alt={`${restaurantName} logo`}
              fill
              sizes="80px"
              className="object-cover"
              unoptimized={isLocalStorageUrl(logoUrl)}
            />
          ) : (
            <span aria-hidden="true" className="font-display text-muted-foreground text-2xl font-bold">
              {restaurantName.trim().charAt(0).toUpperCase()}
            </span>
          )}
          {busy && (
            <span className="bg-background/70 absolute inset-0 grid place-items-center">
              <Loader2 className="size-5 animate-spin" aria-label="Saving" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="logo-heading" className="font-display text-base font-semibold">Restaurant logo</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Shown in your dashboard and on the guest QR menu. A square PNG with a plain or transparent background works best.
          </p>
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                ref={input}
                type="file"
                accept={ACCEPT}
                hidden
                onChange={(e) => upload(e.target.files?.[0])}
              />
              <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
                <ImagePlus /> {logoUrl ? "Change logo" : "Upload logo"}
              </Button>
              {logoUrl && (
                <Button type="button" variant="outline" disabled={busy} onClick={remove}>
                  <Trash2 /> Remove
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
