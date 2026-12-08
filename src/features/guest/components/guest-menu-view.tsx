"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Image from "next/image";
import { Box, Clock, Flame, ImageIcon, Search, Star } from "lucide-react";
import { DietMark } from "@/components/menu/diet-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ModelViewer } from "@/features/food-3d/components/model-viewer";
import { formatMoney } from "@/lib/money";
import { isLocalStorageUrl } from "@/lib/storage";
import { useCloseOnBack } from "../back-guard";
import type { CartLine } from "../cart";
import type { GuestMenu, GuestMenuItem, GuestOffer } from "../menu-data";
import {
  CategoryTiles,
  FeaturedSlider,
  OfferBanner,
  PopularPicks,
  scrollToId,
} from "./guest-home";
import { ItemConfigurator } from "./item-configurator";

const SPICE = ["", "Mild", "Medium", "Hot"];

function itemDisplayPrice(item: GuestMenuItem, currency: string) {
  if (item.variants.length > 0) {
    const minMinor = Math.min(...item.variants.map((v) => v.priceMinor));
    return {
      label: `from ${formatMoney(minMinor, currency)}`,
      minor: minMinor,
      hasRange: true,
    };
  }
  return {
    label: formatMoney(item.priceMinor, currency),
    minor: item.priceMinor,
    hasRange: false,
  };
}

function selectionHint(minSelect: number, maxSelect: number | null) {
  if (minSelect === 0)
    return maxSelect === null ? "Optional" : `Optional, up to ${maxSelect}`;
  if (maxSelect === minSelect) return `Choose ${minSelect}`;
  return maxSelect === null
    ? `Choose at least ${minSelect}`
    : `Choose ${minSelect}–${maxSelect}`;
}

function Highlights({ item }: { item: GuestMenuItem }) {
  return (
    <>
      {item.model && (
        <Badge
          variant="outline"
          className="animate-shimmer border-primary/35 text-primary bg-primary/10 backdrop-blur-xs"
        >
          <Box /> 3D
        </Badge>
      )}
      {item.isBestseller && (
        <Badge variant="secondary" className="glass">
          Bestseller
        </Badge>
      )}
      {item.isChefRecommended && (
        <Badge variant="secondary" className="glass">
          <Star /> Chef&apos;s pick
        </Badge>
      )}
      {item.isPopular && (
        <Badge variant="secondary" className="glass">
          Popular
        </Badge>
      )}
      {item.spiceLevel > 0 && (
        <Badge variant="outline">
          <Flame /> {SPICE[item.spiceLevel]}
        </Badge>
      )}
      {item.isVegan && <Badge variant="outline">Vegan</Badge>}
      {item.isGlutenFree && <Badge variant="outline">Gluten-free</Badge>}
    </>
  );
}

function ItemDetail({
  item,
  currency,
  onClose,
  onAdd,
}: {
  item: GuestMenuItem;
  currency: string;
  onClose: () => void;
  onAdd?: (line: CartLine) => void;
}) {
  const canAdd = Boolean(onAdd) && !item.soldOut;
  const [show3d, setShow3d] = useState(false);
  // The quantity + Add bar renders here, pinned under the scrolling details,
  // so guests never have to scroll to reach it.
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const price = itemDisplayPrice(item, currency);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        // dvh = the visible screen height on phones (vh includes the area behind the
        // browser bars). The details scroll; the Add bar below them stays put.
        className="mx-auto max-h-[92dvh] max-w-2xl gap-0 overflow-hidden rounded-t-2xl p-0"
      >
        <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain *:shrink-0">
          {item.model && show3d && (
            <ModelViewer
              model={item.model}
              alt={`3D model of ${item.name}`}
              className="aspect-square max-h-[55vh] w-full rounded-none sm:aspect-[16/10]"
            />
          )}
          {item.image && !(item.model && show3d) && (
            <div className="bg-muted relative aspect-[16/10] w-full overflow-hidden">
              <Image
                src={item.image.url}
                alt={item.image.alt}
                fill
                sizes="(max-width: 672px) 100vw, 672px"
                className="object-cover"
                placeholder={item.image.blurDataUrl ? "blur" : "empty"}
                blurDataURL={item.image.blurDataUrl ?? undefined}
                unoptimized={isLocalStorageUrl(item.image.url)}
              />
              <div
                aria-hidden="true"
                className="from-card via-card/15 pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t to-transparent"
              />
            </div>
          )}
          <SheetHeader className="px-5 pt-5 pb-2 pr-12">
            <SheetTitle className="font-display flex items-center gap-2 text-xl">
              <DietMark diet={item.dietType} /> {item.name}
            </SheetTitle>
            <SheetDescription className="flex flex-wrap items-baseline gap-2">
              <span className="text-foreground tabular text-base font-semibold">
                {price.label}
              </span>
              {!price.hasRange &&
                item.compareAtMinor !== null &&
                item.compareAtMinor > item.priceMinor && (
                  <s className="text-muted-foreground tabular">
                    {formatMoney(item.compareAtMinor, currency)}
                  </s>
                )}
              {item.portionLabel && <span>· {item.portionLabel}</span>}
              {item.soldOut && <Badge variant="destructive">Sold out</Badge>}
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-5 px-5 pt-2 pb-8 text-sm">
            {item.model && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 justify-self-start rounded-xl"
                aria-pressed={show3d}
                onClick={() => setShow3d((v) => !v)}
              >
                {show3d ? <ImageIcon /> : <Box />}
                {show3d
                  ? item.image
                    ? "Show photo"
                    : "Hide 3D view"
                  : item.model.arEnabled
                    ? "View in 3D and on your table"
                    : "View in 3D"}
              </Button>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Highlights item={item} />
            </div>
            {item.description && (
              <p className="text-foreground/90 leading-relaxed">
                {item.description}
              </p>
            )}
            {item.ingredients && (
              <section>
                <h3 className="mb-1 font-medium">Ingredients</h3>
                <p className="text-muted-foreground leading-relaxed">
                  {item.ingredients}
                </p>
              </section>
            )}
            {!canAdd && (
              <>
                {item.variants.length > 0 && (
                  <section>
                    <h3 className="mb-2 font-medium">Sizes and variants</h3>
                    <ul className="divide-y rounded-xl border">
                      {item.variants.map((v) => (
                        <li
                          key={v.id}
                          className="flex justify-between px-3.5 py-2.5"
                        >
                          <span>{v.name}</span>
                          <span className="tabular font-medium">
                            {formatMoney(v.priceMinor, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {item.addonGroups.map((g) => (
                  <section key={g.id}>
                    <h3 className="mb-2 flex items-baseline justify-between font-medium">
                      {g.name}
                      <span className="text-muted-foreground text-xs font-normal">
                        {selectionHint(g.minSelect, g.maxSelect)}
                      </span>
                    </h3>
                    <ul className="divide-y rounded-xl border">
                      {g.options.map((o) => (
                        <li
                          key={o.id}
                          className="flex justify-between px-3.5 py-2.5"
                        >
                          <span>{o.name}</span>
                          {o.priceMinor > 0 && (
                            <span className="tabular">
                              +{formatMoney(o.priceMinor, currency)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            )}
            {(item.prepTimeMinutes !== null || item.caloriesKcal !== null) && (
              <dl className="text-muted-foreground flex flex-wrap gap-4 text-xs">
                {item.prepTimeMinutes !== null && (
                  <div className="flex items-center gap-1.5">
                    <dt className="sr-only">Preparation time</dt>
                    <dd className="flex items-center gap-1">
                      <Clock className="size-3.5" /> About{" "}
                      {item.prepTimeMinutes} min
                    </dd>
                  </div>
                )}
                {item.caloriesKcal !== null && (
                  <div>
                    <dt className="sr-only">Energy</dt>
                    <dd>{item.caloriesKcal} kcal</dd>
                  </div>
                )}
              </dl>
            )}
            {item.allergens.length > 0 && (
              <p className="border-warning/30 bg-warning-muted text-warning rounded-xl border p-3 text-xs leading-relaxed">
                <strong>Contains:</strong> {item.allergens.join(", ")}. Tell
                your server about any allergies.
              </p>
            )}
            {canAdd && onAdd && (
              <ItemConfigurator
                item={item}
                currency={currency}
                footerSlot={footer}
                onAdd={(line) => {
                  onAdd(line);
                  onClose();
                }}
              />
            )}
          </div>
        </div>
        {canAdd && onAdd && (
          <div
            ref={setFooter}
            className="glass-strong shrink-0 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-elev-2"
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

export function GuestMenuView({
  menu,
  currency,
  pricesIncludeTax,
  onAdd,
  offers = [],
  compact = false,
}: {
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  /** When set, guests can configure items and add them to the cart. */
  onAdd?: (line: CartLine) => void;
  /** Live coupons shown as an offer banner. */
  offers?: GuestOffer[];
  /** Staff screens (POS): just search and the dish list, no home sections or phone Back handling. */
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [open, setOpen] = useState<GuestMenuItem | null>(null);
  useCloseOnBack(!compact && open !== null, () => setOpen(null));
  const [activeCatId, setActiveCatId] = useState<string | null>(null);
  const q = useDeferredValue(query.trim().toLowerCase());

  const categories = useMemo(
    () =>
      menu.categories
        .map((c) => ({
          ...c,
          items: c.items.filter(
            (i) =>
              (!vegOnly || i.dietType === "veg") &&
              (!q ||
                i.name.toLowerCase().includes(q) ||
                (i.description ?? "").toLowerCase().includes(q)),
          ),
        }))
        .filter((c) => c.items.length > 0),
    [menu, q, vegOnly],
  );

  const { featured, popular } = useMemo(() => {
    const all = menu.categories
      .flatMap((c) => c.items)
      .filter((i) => !vegOnly || i.dietType === "veg");
    const flagged = all.filter(
      (i) => i.isBestseller || i.isChefRecommended || i.isPopular,
    );
    const withImage = (list: GuestMenuItem[]) =>
      list.filter((i) => i.image && !i.soldOut);
    const feat = withImage(flagged).length
      ? withImage(flagged)
      : withImage(all);
    return { featured: feat.slice(0, 4), popular: flagged.slice(0, 10) };
  }, [menu, vegOnly]);

  if (menu.categories.length === 0) {
    return (
      <div className="px-4 py-10">
        <div className="bg-card rounded-2xl border border-dashed p-8 text-center">
          <p className="font-display text-base font-semibold">
            {compact ? "No dishes to sell yet" : "Menu is being prepared"}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {compact
              ? "Add dishes in Menu Management, or check they are available at this branch."
              : "Please ask your server for today's dishes."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="glass-strong sticky top-0 z-10 mt-4 border-x-0 border-t-0 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes…"
              aria-label="Search dishes"
              className="bg-card shadow-elev-1 h-12 rounded-2xl border pl-10 text-[15px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            aria-pressed={vegOnly}
            aria-label="Veg only"
            className={`shadow-elev-1 flex h-12 shrink-0 items-center gap-2 rounded-2xl border px-3.5 text-sm font-semibold transition-colors ${
              vegOnly
                ? "border-green-700/50 bg-green-600/15 text-green-700 dark:text-green-400"
                : "bg-card"
            }`}
          >
            <DietMark diet="veg" />
            Veg
            <span
              aria-hidden
              className={`flex size-4 items-center justify-center rounded-full border text-[10px] ${
                vegOnly ? "border-green-700 bg-green-700 text-white" : ""
              }`}
            >
              {vegOnly ? "✓" : ""}
            </span>
          </button>
        </div>
      </div>

      {!q && !compact && (
        <>
          <FeaturedSlider
            items={featured}
            currency={currency}
            onOpen={setOpen}
          />
          <CategoryTiles
            categories={categories}
            active={activeCatId}
            onSelect={(id) => {
              setActiveCatId(id);
              scrollToId(id ? `cat-${id}` : "full-menu");
            }}
          />
          <PopularPicks
            items={popular}
            currency={currency}
            onOpen={setOpen}
            onViewAll={() => scrollToId("full-menu")}
          />
          <OfferBanner offers={offers} currency={currency} />
        </>
      )}

      <h2
        id="full-menu"
        className="font-display scroll-mt-20 px-4 pt-8 text-xl font-bold tracking-tight"
      >
        {q ? "Search results" : "All dishes"}
      </h2>

      {categories.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="text-muted-foreground text-sm">
            No dishes match your search.
          </p>
        </div>
      ) : (
        <div className="grid gap-8 px-4 pt-3 pb-6">
          {categories.map((c) => (
            <section
              key={c.id}
              id={`cat-${c.id}`}
              className="scroll-mt-20"
              aria-labelledby={`cat-h-${c.id}`}
            >
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <div>
                  <h2
                    id={`cat-h-${c.id}`}
                    className="font-display text-lg font-semibold tracking-tight"
                  >
                    {c.name}
                  </h2>
                  {c.description && (
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {c.description}
                    </p>
                  )}
                </div>
                <span className="text-muted-foreground tabular text-xs">
                  {c.items.length}
                </span>
              </div>
              <ul className="grid gap-3">
                {c.items.map((item) => {
                  const price = itemDisplayPrice(item, currency);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(item)}
                        className="group/dish bg-card hover:border-primary/35 card-hover flex min-h-28 w-full gap-3.5 rounded-2xl border p-3.5 text-left shadow-elev-1 focus-visible:outline-2"
                        aria-label={`${item.name}, ${price.label}${item.soldOut ? ", sold out" : ""}. Show details`}
                      >
                        <div
                          className={
                            item.soldOut
                              ? "min-w-0 flex-1 opacity-60"
                              : "min-w-0 flex-1"
                          }
                        >
                          <p className="font-display flex items-center gap-2 text-[15px] font-semibold leading-snug">
                            <DietMark diet={item.dietType} />
                            <span className="truncate">{item.name}</span>
                          </p>
                          <p className="mt-1 flex flex-wrap items-baseline gap-2 text-sm">
                            <span className="tabular font-semibold">
                              {price.label}
                            </span>
                            {!price.hasRange &&
                              item.compareAtMinor !== null &&
                              item.compareAtMinor > item.priceMinor && (
                                <s className="text-muted-foreground tabular text-xs">
                                  {formatMoney(item.compareAtMinor, currency)}
                                </s>
                              )}
                            {item.variants.length > 0 && (
                              <span className="text-muted-foreground text-xs">
                                · {item.variants.length} sizes
                              </span>
                            )}
                          </p>
                          {item.description && (
                            <p className="text-muted-foreground mt-1.5 line-clamp-2 text-xs leading-relaxed">
                              {item.description}
                            </p>
                          )}
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {item.soldOut ? (
                              <Badge variant="destructive">Sold out</Badge>
                            ) : (
                              <Highlights item={item} />
                            )}
                          </div>
                        </div>
                        {item.image && (
                          <div className="bg-muted relative size-24 shrink-0 overflow-hidden rounded-xl border sm:size-28">
                            <Image
                              src={item.image.url}
                              alt={item.image.alt}
                              fill
                              sizes="(max-width: 640px) 96px, 112px"
                              className={
                                item.soldOut
                                  ? "object-cover grayscale transition-transform duration-300"
                                  : "object-cover transition-transform duration-300 group-hover/dish:scale-105 group-active/dish:scale-105"
                              }
                              placeholder={
                                item.image.blurDataUrl ? "blur" : "empty"
                              }
                              blurDataURL={item.image.blurDataUrl ?? undefined}
                              unoptimized={isLocalStorageUrl(item.image.url)}
                            />
                          </div>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <p className="text-muted-foreground px-4 pb-10 text-center text-xs">
        Prices in {currency}, {pricesIncludeTax ? "including" : "excluding"}{" "}
        applicable taxes.{!onAdd && " To order, please tell your server."}
      </p>
      {open && (
        <ItemDetail
          item={open}
          currency={currency}
          onAdd={onAdd}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
