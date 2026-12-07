"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { PackageCheck, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney } from "@/lib/money";
import { createPurchaseOrderAction, createSupplierAction, receivePurchaseOrderAction } from "../inventory-actions";
import type { PurchaseOrderRow, SupplierRow } from "../inventory-data";

export function SuppliersView({
  slug,
  branchId,
  currency,
  suppliers,
  purchaseOrders,
  ingredients,
  canManage,
}: {
  slug: string;
  branchId: string;
  currency: string;
  suppliers: SupplierRow[];
  purchaseOrders: PurchaseOrderRow[];
  ingredients: { id: string; name: string; base_unit: string; cost_per_unit_minor: number }[];
  canManage: boolean;
}) {
  const [pending, start] = useTransition();
  const [supDialog, setSupDialog] = useState(false);
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supEmail, setSupEmail] = useState("");

  const [poDialog, setPoDialog] = useState(false);
  const [poSupplierChoice, setPoSupplier] = useState("");
  const [poIngChoice, setPoIng] = useState("");
  // Fall back to the first option: the lists can be empty when the page loads and gain
  // entries later (adding the first supplier), and the select shows the first option.
  const poSupplier = suppliers.some((s) => s.id === poSupplierChoice) ? poSupplierChoice : (suppliers[0]?.id ?? "");
  const poIng = ingredients.some((i) => i.id === poIngChoice) ? poIngChoice : (ingredients[0]?.id ?? "");
  const [poQty, setPoQty] = useState("1000");

  const [receivePo, setReceivePo] = useState<PurchaseOrderRow | null>(null);
  const [invoiceRef, setInvoiceRef] = useState("");

  return (
    <Tabs defaultValue="pos" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="pos">Purchase Orders ({purchaseOrders.length})</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers ({suppliers.length})</TabsTrigger>
        </TabsList>
        {canManage ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setSupDialog(true)}>
              <Plus className="mr-1.5 size-4" />
              Add Supplier
            </Button>
            {suppliers.length > 0 && ingredients.length > 0 ? (
              <Button size="sm" onClick={() => setPoDialog(true)}>
                <Plus className="mr-1.5 size-4" />
                New Purchase Order
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <TabsContent value="pos" className="space-y-3">
        {purchaseOrders.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No purchase orders yet.
            </CardContent>
          </Card>
        ) : (
          purchaseOrders.map((po) => (
            <Card key={po.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
                <div>
                  <p className="font-semibold">
                    {po.po_number} · {po.supplier_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {po.items.map((i) => `${i.quantity_ordered} ${i.base_unit} ${i.ingredient_name}`).join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium tabular-nums">{formatMoney(po.total_minor, currency)}</span>
                  <Badge variant={po.status === "received" ? "default" : "outline"}>{po.status.replace("_", " ")}</Badge>
                  {canManage && ["sent", "partially_received"].includes(po.status) ? (
                    <Button size="sm" onClick={() => setReceivePo(po)}>
                      <PackageCheck className="mr-1.5 size-4" />
                      Receive
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </TabsContent>

      <TabsContent value="suppliers" className="space-y-3">
        {suppliers.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No suppliers added yet.
            </CardContent>
          </Card>
        ) : (
          <div className="divide-y rounded-xl border bg-card">
            {suppliers.map((s) => (
              <div key={s.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[s.phone, s.email, s.payment_terms].filter(Boolean).join(" · ") || "No contact details"}
                  </p>
                </div>
                <Badge variant={s.is_active ? "secondary" : "outline"}>{s.is_active ? "Active" : "Inactive"}</Badge>
              </div>
            ))}
          </div>
        )}
      </TabsContent>

      <Dialog open={supDialog} onOpenChange={setSupDialog}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Supplier</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="sup-name">Name</Label><Input id="sup-name" value={supName} onChange={(e) => setSupName(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sup-phone">Phone</Label><Input id="sup-phone" type="tel" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sup-email">Email</Label><Input id="sup-email" type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSupDialog(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await createSupplierAction(slug, { name: supName, phone: supPhone, email: supEmail });
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setSupName(""); setSupDialog(false); }
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={poDialog} onOpenChange={setPoDialog}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Purchase Order</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="po-supplier">Supplier</Label>
              <select id="po-supplier" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={poSupplier} onChange={(e) => setPoSupplier(e.target.value)}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="po-ingredient">Ingredient</Label>
              <select id="po-ingredient" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={poIng} onChange={(e) => setPoIng(e.target.value)}>
                {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.base_unit})</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="po-qty">Quantity</Label>
              <Input id="po-qty" inputMode="decimal" value={poQty} onChange={(e) => setPoQty(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPoDialog(false)}>Cancel</Button>
            <Button
              disabled={pending || !poSupplier || !poIng}
              onClick={() => {
                const ing = ingredients.find((i) => i.id === poIng);
                start(async () => {
                  const res = await createPurchaseOrderAction(slug, branchId, poSupplier, [
                    { ingredient_id: poIng, quantity: Number(poQty), unit_cost_minor: ing?.cost_per_unit_minor ?? 0 },
                  ]);
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setPoDialog(false); }
                });
              }}
            >
              Create PO
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(receivePo)} onOpenChange={(o) => !o && setReceivePo(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Receive {receivePo?.po_number}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="po-invoice-ref">Supplier Invoice Ref</Label>
              <Input id="po-invoice-ref" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="INV-8821" />
            </div>
            <p className="text-xs text-muted-foreground">
              Receives all remaining ordered quantities into branch stock.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceivePo(null)}>Cancel</Button>
            <Button
              disabled={pending || !receivePo}
              onClick={() => {
                const items = receivePo!.items
                  .filter((i) => i.quantity_ordered > i.quantity_received)
                  .map((i) => ({ po_item_id: i.id, quantity_received: i.quantity_ordered - i.quantity_received }));
                start(async () => {
                  const res = await receivePurchaseOrderAction(slug, receivePo!.id, invoiceRef, items);
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setReceivePo(null); setInvoiceRef(""); }
                });
              }}
            >
              Confirm Receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
