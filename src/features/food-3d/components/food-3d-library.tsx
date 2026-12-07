"use client";

import { useRef, useState, useTransition } from "react";
import Image from "next/image";
import { toast } from "sonner";
import {
  Apple,
  Box,
  Camera,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { EmptyState } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/actions";
import { FOOD_3D_BUCKET, isLocalStorageUrl } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  deleteModelAction,
  publishModelAction,
  recordModelAction,
  saveModelSettingsAction,
  savePosterAction,
} from "../actions";
import type { LibraryItem, ModelAsset } from "../data";
import {
  MAX_MODEL_BYTES,
  MODEL_ACCEPT,
  MODEL_CONTENT_TYPE,
  RECOMMENDED_MODEL_BYTES,
  checkModelHeader,
  type ModelKind,
} from "../model-file";
import { ModelViewer, type ModelViewerElement } from "./model-viewer";

type Filter = "all" | "with" | "without" | "live";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All dishes" },
  { value: "with", label: "With a model" },
  { value: "without", label: "No model yet" },
  { value: "live", label: "Visible to guests" },
];

const mb = (bytes: number | null) =>
  bytes ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : "";

function useRunner() {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, after?: () => void) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.();
      } else toast.error(r.error);
    });
  return [pending, run] as const;
}

function ModelStatus({ item }: { item: LibraryItem }) {
  if (!item.glb) return <Badge variant="outline">No model</Badge>;
  if (item.glb.isDevAsset) return <Badge variant="secondary">Test model</Badge>;
  if (item.glb.isPublished) return <Badge>Visible to guests</Badge>;
  if (!item.glb.isEnabled) return <Badge variant="outline">Off</Badge>;
  return <Badge variant="secondary">Hidden from guests</Badge>;
}

function UploadButton({
  slug,
  restaurantId,
  itemId,
  kind,
  replacing,
  disabled,
}: {
  slug: string;
  restaurantId: string;
  itemId: string;
  kind: ModelKind;
  replacing: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isDev, setIsDev] = useState(false);
  const [license, setLicense] = useState("");
  const [busy, setBusy] = useState(false);

  async function pick(f: File | undefined) {
    if (input.current) input.current.value = "";
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(`.${kind}`))
      return toast.error(`Choose a .${kind} file.`);
    if (f.size > MAX_MODEL_BYTES)
      return toast.error("Models must be smaller than 50 MB.");
    const check = checkModelHeader(
      kind,
      new Uint8Array(await f.slice(0, 16).arrayBuffer()),
      f.size,
    );
    if (!check.ok) return toast.error(check.error);
    setFile(f);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    try {
      const path = `${restaurantId}/items/${itemId}/${crypto.randomUUID()}.${kind}`;
      const { error } = await getSupabaseBrowserClient()
        .storage.from(FOOD_3D_BUCKET)
        .upload(path, file, {
          contentType: MODEL_CONTENT_TYPE[kind],
          cacheControl: "31536000",
          upsert: false,
        });
      if (error) {
        toast.error("Upload failed. Check your connection and try again.");
        return;
      }
      const r = await recordModelAction(slug, itemId, {
        kind,
        path,
        isDevAsset: isDev,
        licenseNote: license,
      });
      if (r.ok) {
        toast.success(r.message ?? "Model uploaded.");
        setFile(null);
      } else toast.error(r.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={MODEL_ACCEPT[kind]}
        hidden
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <Button
        type="button"
        variant={replacing ? "outline" : "default"}
        size="sm"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {kind === "usdz" ? <Apple /> : <Upload />}
        {replacing
          ? `Replace ${kind.toUpperCase()}`
          : `Upload ${kind.toUpperCase()}`}
      </Button>
      <Dialog open={!!file} onOpenChange={(o) => !o && !busy && setFile(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload {file?.name}</DialogTitle>
            <DialogDescription>
              {mb(file?.size ?? null)}
              {file &&
                file.size > RECOMMENDED_MODEL_BYTES &&
                " · Large models load slowly on phones. Aim for under 10 MB."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">
            <label className="flex items-start gap-2">
              <Checkbox
                checked={isDev}
                onCheckedChange={(v) => setIsDev(v === true)}
                className="mt-0.5"
              />
              <span>
                This is a test or placeholder model
                <span className="text-muted-foreground block text-xs">
                  Test models can be previewed here but are never shown to
                  guests.
                </span>
              </span>
            </label>
            <div className="grid gap-1">
              <Label htmlFor={`license-${kind}`}>
                Source or licence (optional)
              </Label>
              <Input
                id={`license-${kind}`}
                value={license}
                onChange={(e) => setLicense(e.target.value)}
                maxLength={300}
                placeholder="e.g. Scanned in-house, 2026"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setFile(null)}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={upload}>
              {busy && <Loader2 className="animate-spin" />}
              {busy ? "Uploading…" : "Upload"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SettingsForm({
  slug,
  asset,
  onChange,
}: {
  slug: string;
  asset: ModelAsset;
  onChange: (a: ModelAsset) => void;
}) {
  const [pending, run] = useRunner();
  const set = (patch: Partial<ModelAsset>) => onChange({ ...asset, ...patch });
  const rot = (axis: "x" | "y" | "z", value: string) =>
    set({ rotation: { ...asset.rotation, [axis]: Number(value) || 0 } });
  return (
    <form
      className="grid gap-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          saveModelSettingsAction(slug, asset.id, {
            scale: asset.scale,
            rotationX: asset.rotation.x,
            rotationY: asset.rotation.y,
            rotationZ: asset.rotation.z,
            arEnabled: asset.arEnabled,
            isEnabled: asset.isEnabled,
          }),
        );
      }}
    >
      <div className="grid grid-cols-4 gap-2">
        <label className="grid gap-1">
          Scale
          <Input
            type="number"
            step="0.01"
            min={0.01}
            max={100}
            value={asset.scale}
            onChange={(e) => set({ scale: Number(e.target.value) || 1 })}
          />
        </label>
        {(["x", "y", "z"] as const).map((axis) => (
          <label key={axis} className="grid gap-1">
            Turn {axis.toUpperCase()}°
            <Input
              type="number"
              step={15}
              min={-360}
              max={360}
              value={asset.rotation[axis]}
              onChange={(e) => rot(axis, e.target.value)}
            />
          </label>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Models should be modelled at real size in metres, so the dish appears
        life-size in AR.
      </p>
      <label className="flex items-center justify-between gap-2">
        <span>View on the table (AR)</span>
        <Switch
          checked={asset.arEnabled}
          onCheckedChange={(v) => set({ arEnabled: v })}
        />
      </label>
      <label className="flex items-center justify-between gap-2">
        <span>Model on</span>
        <Switch
          checked={asset.isEnabled}
          onCheckedChange={(v) => set({ isEnabled: v })}
        />
      </label>
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={pending}
      >
        {pending && <Loader2 className="animate-spin" />} Save settings
      </Button>
    </form>
  );
}

function ModelSheet({
  slug,
  restaurantId,
  item,
  canManage,
  canPublish,
  onClose,
}: {
  slug: string;
  restaurantId: string;
  item: LibraryItem;
  canManage: boolean;
  canPublish: boolean;
  onClose: () => void;
}) {
  const [pending, run] = useRunner();
  // Local copy so scale/rotation changes preview live; reset when the server copy changes.
  const [draft, setDraft] = useState<{
    source: ModelAsset;
    value: ModelAsset;
  } | null>(null);
  const glb = item.glb && draft?.source === item.glb ? draft.value : item.glb;
  const viewer = useRef<ModelViewerElement | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ModelAsset | null>(null);

  async function capturePoster() {
    if (!viewer.current || !item.glb) return;
    setCapturing(true);
    try {
      const blob = await viewer.current.toBlob({
        mimeType: "image/webp",
        qualityArgument: 0.85,
        idealAspect: true,
      });
      const path = `${restaurantId}/items/${item.id}/${crypto.randomUUID()}.webp`;
      const { error } = await getSupabaseBrowserClient()
        .storage.from(FOOD_3D_BUCKET)
        .upload(path, blob, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: false,
        });
      if (error) {
        toast.error("Could not upload the preview image.");
        return;
      }
      const r = await savePosterAction(slug, item.glb.id, path);
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
    } catch {
      toast.error(
        "Could not capture the preview. Wait until the model has loaded.",
      );
    } finally {
      setCapturing(false);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            {item.name} <ModelStatus item={item} />
          </SheetTitle>
          <SheetDescription>
            Upload a GLB model for every phone and browser. Add a USDZ file too
            so iPhones can place the dish on the table.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-5 px-4 pb-8">
          {glb ? (
            <ModelViewer
              model={{
                glbUrl: glb.url,
                usdzUrl: item.usdz?.url ?? null,
                posterUrl: glb.posterUrl,
                scale: glb.scale,
                rotation: glb.rotation,
                arEnabled: glb.arEnabled,
              }}
              alt={`3D model of ${item.name}`}
              autoRotate={false}
              className="aspect-square w-full"
              onElement={(el) => {
                viewer.current = el;
              }}
            />
          ) : (
            <div className="text-muted-foreground flex aspect-video flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm">
              <Box className="size-8" aria-hidden />
              No 3D model yet
            </div>
          )}

          {glb && canPublish && (
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <div>
                <p className="font-medium">Show to guests</p>
                <p className="text-muted-foreground text-xs">
                  {glb.isDevAsset
                    ? "Test models are never shown to guests."
                    : "Guests see a “View in 3D” button on this dish."}
                </p>
              </div>
              <Button
                size="sm"
                variant={glb.isPublished ? "outline" : "default"}
                disabled={pending || glb.isDevAsset}
                onClick={() =>
                  run(() => publishModelAction(slug, item.id, !glb.isPublished))
                }
              >
                {glb.isPublished ? <EyeOff /> : <Eye />}
                {glb.isPublished ? "Hide" : "Show"}
              </Button>
            </div>
          )}
          {glb && !canPublish && !glb.isPublished && !glb.isDevAsset && (
            <p className="text-muted-foreground rounded-lg border p-3 text-sm">
              A manager with publish rights needs to show this model to guests.
            </p>
          )}

          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Files</h3>
            {(["glb", "usdz"] as const).map((kind) => {
              const asset = kind === "glb" ? item.glb : item.usdz;
              return (
                <div
                  key={kind}
                  className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {kind === "glb"
                        ? "GLB (all devices)"
                        : "USDZ (iPhone and iPad AR, optional)"}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {asset
                        ? [
                            mb(asset.sizeBytes),
                            asset.isDevAsset && "test model",
                            asset.licenseNote,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "Not uploaded"}
                    </p>
                  </div>
                  {canManage && (
                    <>
                      <UploadButton
                        slug={slug}
                        restaurantId={restaurantId}
                        itemId={item.id}
                        kind={kind}
                        replacing={!!asset}
                        disabled={kind === "usdz" && !item.glb}
                      />
                      {asset && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Delete ${kind.toUpperCase()}`}
                          disabled={pending}
                          onClick={() => setConfirmDelete(asset)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </section>

          {glb && canManage && (
            <section className="grid gap-3">
              <h3 className="text-sm font-semibold">Display</h3>
              <SettingsForm
                slug={slug}
                asset={glb}
                onChange={(value) => setDraft({ source: item.glb!, value })}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={capturing}
                  onClick={capturePoster}
                >
                  {capturing ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Camera />
                  )}{" "}
                  Use this view as the preview image
                </Button>
                {glb.posterUrl && (
                  <Image
                    src={glb.posterUrl}
                    alt=""
                    width={48}
                    height={48}
                    className="size-12 rounded border object-cover"
                    unoptimized={isLocalStorageUrl(glb.posterUrl)}
                  />
                )}
              </div>
            </section>
          )}
        </div>
        <Dialog
          open={!!confirmDelete}
          onOpenChange={(o) => !o && setConfirmDelete(null)}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                Delete the {confirmDelete?.kind.toUpperCase()} file?
              </DialogTitle>
              <DialogDescription>
                The file is removed from storage and can&apos;t be recovered.
                {confirmDelete?.kind === "glb" &&
                  " Guests will no longer see this dish in 3D."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  const target = confirmDelete!;
                  setConfirmDelete(null);
                  run(() => deleteModelAction(slug, target.id));
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}

export function Food3dLibrary({
  slug,
  restaurantId,
  items,
  canManage,
  canPublish,
  initialItemId,
}: {
  slug: string;
  restaurantId: string;
  items: LibraryItem[];
  canManage: boolean;
  canPublish: boolean;
  initialItemId: string | null;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(
    initialItemId && items.some((i) => i.id === initialItemId)
      ? initialItemId
      : null,
  );
  const q = query.trim().toLowerCase();
  const shown = items.filter(
    (i) =>
      (!q || i.name.toLowerCase().includes(q)) &&
      (filter === "all" ||
        (filter === "with" && i.glb) ||
        (filter === "without" && !i.glb) ||
        (filter === "live" && i.glb?.isPublished)),
  );
  const withModel = items.filter((i) => i.glb).length;
  const live = items.filter((i) => i.glb?.isPublished).length;
  const item = items.find((i) => i.id === selected) ?? null;

  if (items.length === 0) {
    return (
      <EmptyState
        title="No dishes yet"
        description="Add dishes on the Menu page, then upload a 3D model for each one here."
      />
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-muted-foreground text-sm">
        {withModel} of {items.length} dishes have a 3D model · {live} visible to
        guests
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search
            className="text-muted-foreground absolute top-2.5 left-2.5 size-4"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dishes"
            className="pl-8"
            aria-label="Search dishes"
          />
        </div>
        {FILTERS.map((f) => (
          <Button
            key={f.value}
            size="sm"
            variant={filter === f.value ? "default" : "outline"}
            onClick={() => setFilter(f.value)}
            aria-pressed={filter === f.value}
          >
            {f.label}
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          No dishes match.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {shown.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => setSelected(i.id)}
                className="hover:bg-muted/50 flex w-full items-center gap-3 p-3 text-left text-sm"
              >
                <span
                  className={cn(
                    "bg-muted relative size-12 shrink-0 overflow-hidden rounded",
                    !i.photoUrl && "flex items-center justify-center",
                  )}
                >
                  {i.glb?.posterUrl || i.photoUrl ? (
                    <Image
                      src={(i.glb?.posterUrl ?? i.photoUrl)!}
                      alt=""
                      fill
                      sizes="48px"
                      className="object-cover"
                      unoptimized={isLocalStorageUrl(
                        (i.glb?.posterUrl ?? i.photoUrl)!,
                      )}
                    />
                  ) : (
                    <Box className="text-muted-foreground size-5" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.name}</span>
                  <span className="text-muted-foreground block text-xs">
                    {i.category ?? "No category"}
                    {i.status !== "published" && " · draft"}
                    {i.usdz && " · iPhone AR"}
                  </span>
                </span>
                <ModelStatus item={i} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {item && (
        <ModelSheet
          slug={slug}
          restaurantId={restaurantId}
          item={item}
          canManage={canManage}
          canPublish={canPublish}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
