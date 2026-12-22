"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Building2, Flag, LifeBuoy, Megaphone, Plus, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { EmptyState, PageHeader, StatTile } from "@/components/dashboard/page-header";
import { StatusBadge, type StatusTone } from "@/components/dashboard/status-badge";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { Tables } from "@/lib/supabase/database.types";
import {
  createAnnouncementAction,
  deleteAnnouncementAction,
  setFeatureFlagAction,
  setRestaurantStatusAction,
  updateTicketStatusAction,
  upsertPlanAction,
} from "../actions";

type PlatformProps = {
  restaurants: Pick<Tables<"restaurants">, "id" | "name" | "slug" | "status" | "created_at">[];
  plans: Tables<"subscription_plans">[];
  flags: Tables<"feature_flags">[];
  announcements: Tables<"platform_announcements">[];
  tickets: (Tables<"support_tickets"> & { restaurantName: string })[];
  auditLogs: Tables<"audit_logs">[];
};

function restaurantTone(status: string): StatusTone {
  if (status === "active") return "success";
  if (status === "trial") return "info";
  if (status === "suspended" || status === "cancelled") return "danger";
  return "neutral";
}

function ticketTone(status: string): StatusTone {
  if (status === "resolved" || status === "closed") return "success";
  if (status === "pending") return "info";
  return "warning";
}

export function PlatformConsole({ restaurants, plans, flags, announcements, tickets, auditLogs }: PlatformProps) {
  const [pending, start] = useTransition();
  const [planOpen, setPlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Tables<"subscription_plans"> | null>(null);
  const [planCode, setPlanCode] = useState("");
  const [planName, setPlanName] = useState("");
  const [planPrice, setPlanPrice] = useState("0");
  const [planCurrency, setPlanCurrency] = useState("INR");
  const [planInterval, setPlanInterval] = useState<"month" | "year">("month");
  const [planTrial, setPlanTrial] = useState("14");
  const [planBranches, setPlanBranches] = useState("1");
  const [planTables, setPlanTables] = useState("25");
  const [planStaff, setPlanStaff] = useState("15");
  const [planStorage, setPlanStorage] = useState("2048");

  const [flagKey, setFlagKey] = useState("");
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");

  function openPlanDialog(plan: Tables<"subscription_plans"> | null) {
    setEditingPlan(plan);
    setPlanCode(plan?.code ?? "");
    setPlanName(plan?.name ?? "");
    setPlanPrice(plan ? String(plan.price_minor) : "0");
    setPlanCurrency(plan?.currency ?? "INR");
    setPlanInterval(plan?.billing_interval === "year" ? "year" : "month");
    setPlanTrial(plan ? String(plan.trial_days) : "14");
    setPlanBranches(plan ? String(plan.max_branches) : "1");
    setPlanTables(plan ? String(plan.max_tables) : "25");
    setPlanStaff(plan ? String(plan.max_staff) : "15");
    setPlanStorage(plan ? String(plan.max_storage_mb) : "2048");
    setPlanOpen(true);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform administration"
        title="Dinezoq Platform Console"
        description="Manage tenant restaurants, subscription plans, feature flags, announcements, support tickets, and audit logs."
      />

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile label="Restaurants" value={restaurants.length} icon={<Building2 className="size-4" />} />
        <StatTile label="Active plans" value={plans.filter((p) => p.is_active).length} icon={<ShieldCheck className="size-4" />} tone="success" />
        <StatTile label="Open tickets" value={tickets.filter((t) => t.status === "open" || t.status === "pending").length} icon={<LifeBuoy className="size-4" />} tone="warning" />
        <StatTile label="Feature flags" value={flags.length} icon={<Flag className="size-4" />} />
      </div>

      <Tabs defaultValue="restaurants">
        <TabsList className="flex-wrap">
          <TabsTrigger value="restaurants">Restaurants</TabsTrigger>
          <TabsTrigger value="plans">Plans</TabsTrigger>
          <TabsTrigger value="flags">Feature flags</TabsTrigger>
          <TabsTrigger value="announcements">Announcements</TabsTrigger>
          <TabsTrigger value="tickets">Support tickets</TabsTrigger>
          <TabsTrigger value="audit">Audit logs</TabsTrigger>
        </TabsList>

        <TabsContent value="restaurants" className="mt-4">
          <Card>
            <CardContent className="pt-6">
              {restaurants.length === 0 ? (
                <EmptyState title="No restaurants yet" description="Restaurants created by owners will appear here." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Slug</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {restaurants.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="text-muted-foreground font-mono text-xs">{r.slug}</TableCell>
                        <TableCell>
                          <StatusBadge tone={restaurantTone(r.status)} dot>{r.status}</StatusBadge>
                        </TableCell>
                        <TableCell className="text-right">
                          {r.status === "suspended" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pending}
                              onClick={() =>
                                start(async () => {
                                  const res = await setRestaurantStatusAction(r.id, "active");
                                  if (!res.ok) toast.error(res.error);
                                  else toast.success(res.message);
                                })
                              }
                            >
                              <ShieldCheck className="size-3.5" /> Reactivate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pending}
                              onClick={() =>
                                start(async () => {
                                  const res = await setRestaurantStatusAction(r.id, "suspended");
                                  if (!res.ok) toast.error(res.error);
                                  else toast.success(res.message);
                                })
                              }
                            >
                              <ShieldAlert className="size-3.5" /> Suspend
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plans" className="mt-4 space-y-4">
          <div className="flex justify-end">
            <Button onClick={() => openPlanDialog(null)}>
              <Plus className="size-4" /> New plan
            </Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <Card key={p.id}>
                <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
                  <div>
                    <CardTitle className="text-base">{p.name}</CardTitle>
                    <p className="text-muted-foreground font-mono text-xs">{p.code}</p>
                  </div>
                  <StatusBadge tone={p.is_active ? "success" : "neutral"}>{p.is_active ? "Active" : "Inactive"}</StatusBadge>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-2xl font-semibold">
                    <Money minor={p.price_minor} currency={p.currency} />
                    <span className="text-muted-foreground text-xs font-normal"> / {p.billing_interval}</span>
                  </p>
                  <ul className="text-muted-foreground space-y-1 text-xs">
                    <li>Trial: {p.trial_days} days</li>
                    <li>Branches: {p.max_branches} · Tables: {p.max_tables} · Staff: {p.max_staff}</li>
                    <li>Storage quota: {p.max_storage_mb} MB</li>
                  </ul>
                  <Button size="sm" variant="outline" className="w-full" onClick={() => openPlanDialog(p)}>
                    Edit plan
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="flags" className="mt-4 space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">Add or update global flag</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1 space-y-1">
                <Label htmlFor="flag-key">Flag key</Label>
                <Input id="flag-key" value={flagKey} onChange={(e) => setFlagKey(e.target.value)} placeholder="platform.self_signup" />
              </div>
              <Button
                disabled={pending || !flagKey.trim()}
                onClick={() =>
                  start(async () => {
                    const res = await setFeatureFlagAction(flagKey, true);
                    if (!res.ok) toast.error(res.error);
                    else { toast.success(res.message); setFlagKey(""); }
                  })
                }
              >
                Enable flag
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              {flags.length === 0 ? (
                <EmptyState title="No feature flags" description="Add a flag key above to control platform capabilities." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Key</TableHead>
                      <TableHead>Scope</TableHead>
                      <TableHead className="text-right">Enabled</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {flags.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell className="font-mono text-xs">{f.key}</TableCell>
                        <TableCell className="text-muted-foreground text-xs">{f.restaurant_id ?? "Global"}</TableCell>
                        <TableCell className="text-right">
                          <Switch
                            checked={f.enabled}
                            disabled={pending || f.restaurant_id !== null}
                            aria-label={`Toggle ${f.key}`}
                            onCheckedChange={(val) =>
                              start(async () => {
                                const res = await setFeatureFlagAction(f.key, val);
                                if (!res.ok) toast.error(res.error);
                                else toast.success(res.message);
                              })
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="announcements" className="mt-4 space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">Publish announcement</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="ann-title">Title</Label>
                <Input id="ann-title" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Scheduled maintenance" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ann-body">Message</Label>
                <Textarea id="ann-body" value={annBody} onChange={(e) => setAnnBody(e.target.value)} rows={3} />
              </div>
              <Button
                disabled={pending || !annTitle.trim() || !annBody.trim()}
                onClick={() =>
                  start(async () => {
                    const res = await createAnnouncementAction(annTitle, annBody);
                    if (!res.ok) toast.error(res.error);
                    else { toast.success(res.message); setAnnTitle(""); setAnnBody(""); }
                  })
                }
              >
                <Megaphone className="size-4" /> Publish
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-3">
            {announcements.map((a) => (
              <Card key={a.id}>
                <CardContent className="flex items-start justify-between gap-4 pt-5">
                  <div>
                    <p className="font-semibold">{a.title}</p>
                    <p className="text-muted-foreground mt-1 text-sm">{a.body}</p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete announcement ${a.title}`}
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const res = await deleteAnnouncementAction(a.id);
                        if (!res.ok) toast.error(res.error);
                        else toast.success(res.message);
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="tickets" className="mt-4">
          <Card>
            <CardContent className="pt-6">
              {tickets.length === 0 ? (
                <EmptyState title="No support tickets" description="Support tickets opened by restaurants appear here." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Restaurant</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Update</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tickets.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-medium">{t.restaurantName}</TableCell>
                        <TableCell>{t.subject}</TableCell>
                        <TableCell><StatusBadge tone={ticketTone(t.status)}>{t.status.replace("_", " ")}</StatusBadge></TableCell>
                        <TableCell className="text-right">
                          <select
                            aria-label={`Status for ticket ${t.subject}`}
                            className="bg-background h-8 rounded-md border px-2 text-xs"
                            value={t.status}
                            disabled={pending}
                            onChange={(e) =>
                              start(async () => {
                                const res = await updateTicketStatusAction(
                                  t.id,
                                  e.target.value as "open" | "pending" | "resolved" | "closed",
                                );
                                if (!res.ok) toast.error(res.error);
                                else toast.success(res.message);
                              })
                            }
                          >
                            <option value="open">Open</option>
                            <option value="pending">Pending</option>
                            <option value="resolved">Resolved</option>
                            <option value="closed">Closed</option>
                          </select>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit" className="mt-4">
          <Card>
            <CardContent className="pt-6">
              {auditLogs.length === 0 ? (
                <EmptyState title="No audit events" description="Recent platform and tenant audit events appear here." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Entity</TableHead>
                      <TableHead>Actor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditLogs.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="tabular text-muted-foreground text-xs">{new Date(l.created_at).toLocaleString("en-IN")}</TableCell>
                        <TableCell className="font-mono text-xs">{l.action}</TableCell>
                        <TableCell className="text-xs">{l.entity_type}</TableCell>
                        <TableCell className="text-muted-foreground font-mono text-xs">{l.actor_user_id ?? "system"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingPlan ? `Edit plan: ${editingPlan.name}` : "Create subscription plan"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="plan-code">Code</Label>
                <Input id="plan-code" value={planCode} onChange={(e) => setPlanCode(e.target.value)} placeholder="pro" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-name">Name</Label>
                <Input id="plan-name" value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Pro" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="plan-price">Price (minor units)</Label>
                <Input id="plan-price" type="number" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-currency">Currency</Label>
                <Input id="plan-currency" value={planCurrency} onChange={(e) => setPlanCurrency(e.target.value.toUpperCase())} maxLength={3} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-interval">Interval</Label>
                <select id="plan-interval" className="bg-background h-9 w-full rounded-md border px-2 text-sm" value={planInterval} onChange={(e) => setPlanInterval(e.target.value as "month" | "year")}>
                  <option value="month">Monthly</option>
                  <option value="year">Yearly</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="plan-trial">Trial days</Label>
                <Input id="plan-trial" type="number" value={planTrial} onChange={(e) => setPlanTrial(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-branches">Max branches</Label>
                <Input id="plan-branches" type="number" value={planBranches} onChange={(e) => setPlanBranches(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-tables">Max tables</Label>
                <Input id="plan-tables" type="number" value={planTables} onChange={(e) => setPlanTables(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-staff">Max staff</Label>
                <Input id="plan-staff" type="number" value={planStaff} onChange={(e) => setPlanStaff(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="plan-storage">Storage quota (MB)</Label>
              <Input id="plan-storage" type="number" value={planStorage} onChange={(e) => setPlanStorage(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanOpen(false)}>Cancel</Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await upsertPlanAction({
                    id: editingPlan?.id,
                    code: planCode,
                    name: planName,
                    priceMinor: Number(planPrice) || 0,
                    currency: planCurrency,
                    billingInterval: planInterval,
                    trialDays: Number(planTrial) || 0,
                    maxBranches: Number(planBranches) || 1,
                    maxTables: Number(planTables) || 1,
                    maxStaff: Number(planStaff) || 1,
                    maxStorageMb: Number(planStorage) || 2048,
                    isActive: true,
                    isPublic: true,
                  });
                  if (!res.ok) toast.error(res.error);
                  else { toast.success(res.message); setPlanOpen(false); }
                })
              }
            >
              Save plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
