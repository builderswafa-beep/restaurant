"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowRightLeft, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney, parseMoneyToMinor } from "@/lib/money";
import {
  addRecipeIngredientAction,
  createIngredientAction,
  createStockTransferAction,
  receiveStockTransferAction,
  recordManualMovementAction,
  removeRecipeIngredientAction,
} from "../inventory-actions";
import type { IngredientRow, RecipeRow, StockMovementRow, StockTransferRow } from "../inventory-data";

export function InventoryView({
  slug,
  branchId,
  currency,
  ingredients,
  movements,
  transfers,
  branches,
  recipes,
  menuItems,
  canManage,
}: {
  slug: string;
  branchId: string;
  currency: string;
  ingredients: IngredientRow[];
  movements: StockMovementRow[];
  transfers: StockTransferRow[];
  branches: { id: string; name: string }[];
  recipes: RecipeRow[];
  menuItems: { id: string; name: string }[];
  canManage: boolean;
}) {
  const [pending, start] = useTransition();
  const [search, setSearch] = useState("");
  const [ingDialog, setIngDialog] = useState(false);
  const [ingName, setIngName] = useState("");
  const [ingCategory, setIngCategory] = useState("");
  const [ingUnit, setIngUnit] = useState<"g" | "ml" | "pcs">("g");
  const [ingCost, setIngCost] = useState("0");
  const [ingReorder, setIngReorder] = useState("0");

  const [moveTarget, setMoveTarget] = useState<IngredientRow | null>(null);
  const [moveType, setMoveType] = useState<"opening" | "adjustment" | "wastage">("adjustment");
  const [moveQty, setMoveQty] = useState("");
  const [moveReason, setMoveReason] = useState("");

  // Selections fall back to the first option, so they stay valid when the lists gain
  // their first entries after the page loads (the select shows the first option).
  const [recipeItemChoice, setRecipeItem] = useState("");
  const [recipeIngChoice, setRecipeIng] = useState("");
  const recipeItem = menuItems.some((x) => x.id === recipeItemChoice) ? recipeItemChoice : (menuItems[0]?.id ?? "");
  const recipeIng = ingredients.some((x) => x.id === recipeIngChoice) ? recipeIngChoice : (ingredients[0]?.id ?? "");
  const [recipeQty, setRecipeQty] = useState("100");

  const [toBranch, setToBranch] = useState(branches.find((b) => b.id !== branchId)?.id ?? "");
  const [txIngChoice, setTxIng] = useState("");
  const txIng = ingredients.some((x) => x.id === txIngChoice) ? txIngChoice : (ingredients[0]?.id ?? "");
  const [txQty, setTxQty] = useState("100");

  const filtered = ingredients.filter((i) =>
    !search.trim() || i.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <Tabs defaultValue="stock" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="stock">Stock ({ingredients.length})</TabsTrigger>
          <TabsTrigger value="recipes">Recipes ({recipes.length})</TabsTrigger>
          <TabsTrigger value="transfers">Transfers ({transfers.length})</TabsTrigger>
          <TabsTrigger value="ledger">Movements</TabsTrigger>
        </TabsList>
        {canManage ? (
          <Button size="sm" onClick={() => setIngDialog(true)}>
            <Plus className="mr-1.5 size-4" />
            Add Ingredient
          </Button>
        ) : null}
      </div>

      <TabsContent value="stock" className="space-y-3">
        <Input
          placeholder="Filter ingredients…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No ingredients yet. Add your first ingredient to track stock and recipes.
            </CardContent>
          </Card>
        ) : (
          <div className="divide-y rounded-xl border bg-card">
            {filtered.map((ing) => {
              const low = ing.reorder_level > 0 && ing.quantity <= ing.reorder_level;
              return (
                <div key={ing.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium flex items-center gap-2">
                      {ing.name}
                      {low ? (
                        <Badge variant="destructive" className="text-[10px]">
                          <AlertTriangle className="mr-1 size-3" />
                          Low stock
                        </Badge>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {ing.category ? `${ing.category} · ` : ""}
                      Reorder at {ing.reorder_level} {ing.base_unit} · Cost {formatMoney(Math.round(ing.cost_per_unit_minor), currency)}/{ing.base_unit}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">
                      {ing.quantity} {ing.base_unit}
                    </span>
                    {canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setMoveTarget(ing);
                          setMoveQty("");
                          setMoveReason("");
                        }}
                      >
                        Adjust
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </TabsContent>

      <TabsContent value="recipes" className="space-y-4">
        {canManage && menuItems.length > 0 && ingredients.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Link Ingredient to Dish</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="rec-dish" className="text-xs">Dish</Label>
                <select
                  id="rec-dish"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={recipeItem}
                  onChange={(e) => setRecipeItem(e.target.value)}
                >
                  {menuItems.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rec-ing" className="text-xs">Ingredient</Label>
                <select
                  id="rec-ing"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={recipeIng}
                  onChange={(e) => setRecipeIng(e.target.value)}
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({i.base_unit})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rec-qty" className="text-xs">Quantity per serving</Label>
                <Input id="rec-qty" className="w-28" value={recipeQty} onChange={(e) => setRecipeQty(e.target.value)} />
              </div>
              <Button
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await addRecipeIngredientAction(slug, recipeItem, recipeIng, Number(recipeQty));
                    if (!res.ok) toast.error(res.error);
                    else toast.success(res.message);
                  })
                }
              >
                Add to Recipe
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {recipes.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No recipes configured yet. Link ingredients to dishes for automatic stock deduction.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {recipes.map((r) => (
              <Card key={r.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{r.menu_item_name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 text-xs">
                  {r.ingredients.map((ri) => (
                    <div key={ri.id} className="flex items-center justify-between">
                      <span>{ri.ingredient_name}</span>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums font-medium">{ri.quantity} {ri.base_unit}</span>
                        {canManage ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            disabled={pending}
                            onClick={() =>
                              start(async () => {
                                const res = await removeRecipeIngredientAction(slug, ri.id);
                                if (!res.ok) toast.error(res.error);
                                else toast.success(res.message);
                              })
                            }
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </TabsContent>

      <TabsContent value="transfers" className="space-y-4">
        {canManage && branches.length > 1 && ingredients.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Dispatch Stock Transfer</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="tx-branch" className="text-xs">To Branch</Label>
                <select
                  id="tx-branch"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={toBranch}
                  onChange={(e) => setToBranch(e.target.value)}
                >
                  {branches.filter((b) => b.id !== branchId).map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tx-ing" className="text-xs">Ingredient</Label>
                <select
                  id="tx-ing"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={txIng}
                  onChange={(e) => setTxIng(e.target.value)}
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({i.base_unit})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tx-qty" className="text-xs">Quantity</Label>
                <Input id="tx-qty" className="w-28" value={txQty} onChange={(e) => setTxQty(e.target.value)} />
              </div>
              <Button
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await createStockTransferAction(slug, branchId, toBranch, [
                      { ingredient_id: txIng, quantity: Number(txQty) },
                    ]);
                    if (!res.ok) toast.error(res.error);
                    else toast.success(res.message);
                  })
                }
              >
                <ArrowRightLeft className="mr-1.5 size-3.5" />
                Dispatch
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {transfers.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No stock transfers for this branch yet.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {transfers.map((t) => (
              <Card key={t.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {t.from_branch_name} → {t.to_branch_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t.items.map((it) => `${it.quantity} ${it.base_unit} ${it.ingredient_name}`).join(", ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={t.status === "received" ? "default" : "outline"}>{t.status.replace("_", " ")}</Badge>
                    {canManage && t.status === "in_transit" && t.to_branch_id === branchId ? (
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            const res = await receiveStockTransferAction(slug, t.id);
                            if (!res.ok) toast.error(res.error);
                            else toast.success(res.message);
                          })
                        }
                      >
                        Receive
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </TabsContent>

      <TabsContent value="ledger">
        {movements.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No stock movements recorded yet.
            </CardContent>
          </Card>
        ) : (
          <div className="divide-y rounded-xl border bg-card">
            {movements.map((m) => (
              <div key={m.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                <div>
                  <span className="font-medium">{m.ingredient_name}</span>
                  <span className="ml-2 text-muted-foreground">{m.movement_type.replace("_", " ")}</span>
                  {m.reason ? <span className="ml-2 text-muted-foreground">· {m.reason}</span> : null}
                </div>
                <span className={m.quantity >= 0 ? "font-semibold text-emerald-600 tabular-nums" : "font-semibold text-destructive tabular-nums"}>
                  {m.quantity > 0 ? `+${m.quantity}` : m.quantity} {m.base_unit}
                </span>
              </div>
            ))}
          </div>
        )}
      </TabsContent>

      <Dialog open={ingDialog} onOpenChange={setIngDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Ingredient</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ing-name">Name</Label>
              <Input id="ing-name" value={ingName} onChange={(e) => setIngName(e.target.value)} placeholder="Paneer" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ing-cat">Category</Label>
                <Input id="ing-cat" value={ingCategory} onChange={(e) => setIngCategory(e.target.value)} placeholder="Dairy" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ing-unit">Base Unit</Label>
                <select
                  id="ing-unit"
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={ingUnit}
                  onChange={(e) => setIngUnit(e.target.value as "g" | "ml" | "pcs")}
                >
                  <option value="g">Grams (g)</option>
                  <option value="ml">Millilitres (ml)</option>
                  <option value="pcs">Pieces (pcs)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ing-cost">Cost / unit ({currency})</Label>
                <Input id="ing-cost" value={ingCost} onChange={(e) => setIngCost(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ing-reorder">Reorder Level</Label>
                <Input id="ing-reorder" value={ingReorder} onChange={(e) => setIngReorder(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIngDialog(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() => {
                const cost = parseMoneyToMinor(ingCost || "0", currency) ?? 0;
                start(async () => {
                  const res = await createIngredientAction(slug, {
                    name: ingName,
                    category: ingCategory,
                    baseUnit: ingUnit,
                    costPerUnitMinor: cost,
                    reorderLevel: Number(ingReorder) || 0,
                  });
                  if (!res.ok) toast.error(res.error);
                  else {
                    toast.success(res.message);
                    setIngName("");
                    setIngDialog(false);
                  }
                });
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(moveTarget)} onOpenChange={(o) => !o && setMoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Stock: {moveTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mov-type">Type</Label>
              <select
                id="mov-type"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={moveType}
                onChange={(e) => setMoveType(e.target.value as "opening" | "adjustment" | "wastage")}
              >
                <option value="opening">Opening Stock (+)</option>
                <option value="adjustment">Adjustment (+/-)</option>
                <option value="wastage">Wastage (-)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mov-qty">Quantity ({moveTarget?.base_unit})</Label>
              <Input id="mov-qty" value={moveQty} onChange={(e) => setMoveQty(e.target.value)} placeholder="500" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mov-reason">Reason</Label>
              <Input id="mov-reason" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} placeholder="Daily count" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveTarget(null)}>Cancel</Button>
            <Button
              disabled={pending || !moveTarget}
              onClick={() =>
                start(async () => {
                  const res = await recordManualMovementAction(slug, branchId, {
                    ingredientId: moveTarget!.id,
                    movementType: moveType,
                    quantity: Number(moveQty),
                    reason: moveReason,
                  });
                  if (!res.ok) toast.error(res.error);
                  else {
                    toast.success(res.message);
                    setMoveTarget(null);
                  }
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
