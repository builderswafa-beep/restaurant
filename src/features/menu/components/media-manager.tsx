"use client";

import { useRef, useState, useTransition } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { ImagePlus, Loader2, Star, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions";
import { MENU_MEDIA_BUCKET, isLocalStorageUrl } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { deleteMediaAction, recordMediaAction, setPrimaryMediaAction, updateMediaAltAction } from "../media-actions";

export type MediaRow = { id: string; url: string; altText: string; isPrimary: boolean; width: number | null; height: number | null };

const MAX_EDGE = 1600;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";

async function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), type, quality));
}

/** Downscales to at most 1600px on the long edge and re-encodes as WebP (also strips EXIF/location data). */
async function prepareImage(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  const blob = await toBlob(canvas, "image/webp", 0.85);

  const tiny = document.createElement("canvas");
  tiny.width = 16;
  tiny.height = Math.max(1, Math.round((16 * height) / width));
  tiny.getContext("2d")!.drawImage(bitmap, 0, 0, tiny.width, tiny.height);
  const blur = tiny.toDataURL("image/jpeg", 0.5);
  bitmap.close();
  return { blob, width, height, blurDataUrl: blur.length <= 2000 ? blur : null };
}

function AltTextInput({ slug, media }: { slug: string; media: MediaRow }) {
  const [value, setValue] = useState(media.altText);
  const [pending, startTransition] = useTransition();
  const save = () => {
    if (value.trim() === media.altText) return;
    startTransition(async () => {
      const r = await updateMediaAltAction(slug, media.id, value);
      if (!r.ok) toast.error(r.error);
    });
  };
  return (
    <Input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      disabled={pending}
      maxLength={200}
      placeholder="Describe the photo"
      aria-label="Photo description for screen readers"
      className="h-7 text-xs"
    />
  );
}

export function MediaManager({
  slug,
  restaurantId,
  itemId,
  itemName,
  media,
  canManage,
}: {
  slug: string;
  restaurantId: string;
  itemId: string;
  itemName: string;
  media: MediaRow[];
  canManage: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
    });

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    const supabase = getSupabaseBrowserClient();
    try {
      for (const file of Array.from(files)) {
        if (!ACCEPT.split(",").includes(file.type)) {
          toast.error(`${file.name}: use a JPEG, PNG, WebP or AVIF photo.`);
          continue;
        }
        if (file.size > MAX_INPUT_BYTES) {
          toast.error(`${file.name} is larger than 20 MB.`);
          continue;
        }
        let prepared;
        try {
          prepared = await prepareImage(file);
        } catch {
          toast.error(`${file.name} could not be read as an image.`);
          continue;
        }
        const path = `${restaurantId}/items/${itemId}/${crypto.randomUUID()}.webp`;
        const { error } = await supabase.storage
          .from(MENU_MEDIA_BUCKET)
          .upload(path, prepared.blob, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
        if (error) {
          toast.error(`Upload failed for ${file.name}. Check your connection and try again.`);
          continue;
        }
        const result = await recordMediaAction(slug, itemId, {
          path,
          width: prepared.width,
          height: prepared.height,
          blurDataUrl: prepared.blurDataUrl,
          altText: itemName,
        });
        if (result.ok) toast.success(`${file.name} uploaded.`);
        else toast.error(result.error);
      }
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="grid gap-4" aria-labelledby="photos-heading">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 id="photos-heading" className="text-sm font-semibold">
            Photos
          </h2>
          <p className="text-muted-foreground text-xs">Use real photos of the dish. The cover photo is shown on the menu.</p>
        </div>
        {canManage && (
          <>
            <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => upload(e.target.files)} />
            <Button type="button" variant="outline" disabled={uploading || media.length >= 8} onClick={() => input.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              {uploading ? "Uploading…" : "Add photos"}
            </Button>
          </>
        )}
      </div>
      {media.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          No photos yet. Items without photos are shown as text on the menu.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy={pending}>
          {media.map((m) => (
            <li key={m.id} className="grid gap-2">
              <div className="bg-muted relative aspect-[4/3] overflow-hidden rounded-md border">
                <Image src={m.url} alt={m.altText} fill sizes="(min-width: 1024px) 20vw, 45vw" className="object-cover" unoptimized={isLocalStorageUrl(m.url)} />
                {m.isPrimary && <Badge className="absolute top-2 left-2">Cover</Badge>}
              </div>
              {canManage && (
                <>
                  <AltTextInput slug={slug} media={m} />
                  <div className="flex gap-1">
                    {!m.isPrimary && (
                      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => run(() => setPrimaryMediaAction(slug, itemId, m.id))}>
                        <Star /> Make cover
                      </Button>
                    )}
                    <Button type="button" variant="ghost" size="sm" className="ml-auto" disabled={pending} aria-label="Delete photo" onClick={() => run(() => deleteMediaAction(slug, m.id))}>
                      <Trash2 />
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
