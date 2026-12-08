"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  BellRing,
  ClipboardList,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/money";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { addLine, cartCount, cartEstimate, setQuantity } from "../cart";
import { useCart } from "../cart-store";
import type { GuestMenu } from "../menu-data";
import { GuestMenuView } from "./guest-menu-view";
import { OrderCelebration, type CelebrationFood } from "./order-celebration";
import { motion } from "motion/react";

type OrderItem = {
  id: string;
  name: string;
  variant: string | null;
  quantity: number;
  line_total_minor: number;
  status: string;
  instructions: string | null;
  options: string[];
};
type Order = {
  id: string;
  number: string;
  status: string;
  placed_at: string;
  estimated_ready_at: string | null;
  subtotal_minor: number;
  tax_minor: number;
  service_charge_minor: number;
  total_minor: number;
  prices_include_tax: boolean;
  rejection_reason: string | null;
  mine: boolean;
  items: OrderItem[];
};
type GuestState = {
  guest: { id: string; status: "pending" | "approved" };
  session: { id: string; channel: string; status: string };
  orders: Order[];
  requests: { id: string; type: string; status: string }[];
};
type Phase =
  | { kind: "joining" }
  | { kind: "pin"; message: string | null }
  | { kind: "error"; message: string }
  | { kind: "ended" }
  | { kind: "ready" };

const ORDER_STATUS: Record<string, string> = {
  placed: "Sent to the kitchen",
  accepted: "Accepted",
  preparing: "Being prepared",
  partially_ready: "Partly ready",
  ready: "Ready, on its way",
  served: "Served",
  completed: "Completed",
  rejected: "Not accepted",
  cancelled: "Cancelled",
};
const ACTIVE = new Set([
  "placed",
  "accepted",
  "preparing",
  "partially_ready",
  "ready",
]);
const REQUESTS = [
  { type: "waiter", label: "Call a waiter" },
  { type: "water", label: "Water, please" },
  { type: "cutlery", label: "Cutlery" },
  { type: "assistance", label: "Other help" },
  { type: "bill", label: "Ask for the bill" },
] as const;

// Pop-ups for changes made by the restaurant while the guest is at the table.
const ORDER_ALERT: Record<string, { kind: "info" | "success" | "error"; text: string }> = {
  accepted: { kind: "info", text: "has been accepted by the kitchen." },
  preparing: { kind: "info", text: "is being prepared." },
  partially_ready: { kind: "info", text: "is partly ready." },
  ready: { kind: "success", text: "is ready and on its way to your table." },
  served: { kind: "success", text: "has been served. Enjoy your meal!" },
  rejected: { kind: "error", text: "could not be accepted." },
  cancelled: { kind: "error", text: "was cancelled." },
};
const REQUEST_LABEL: Record<string, string> = {
  waiter: "Your waiter",
  water: "Water",
  cutlery: "Cutlery",
  assistance: "Help",
  bill: "Your bill",
};

function announceChanges(prev: GuestState | null, next: GuestState) {
  if (!prev) return; // first load: nothing has changed yet
  if (prev.guest.status === "pending" && next.guest.status === "approved") {
    toast.success("You're in! Your server approved you. You can order now.");
  }
  const before = new Map(prev.orders.map((o) => [o.id, o]));
  for (const order of next.orders) {
    const old = before.get(order.id);
    if (!old || old.status === order.status) continue;
    const alert = ORDER_ALERT[order.status];
    if (!alert) continue;
    const who = order.mine ? "Your order" : "Your table's order";
    const reason = order.status === "rejected" && order.rejection_reason ? ` ${order.rejection_reason}` : "";
    toast[alert.kind](`${who} #${order.number} ${alert.text}${reason}`, {
      id: `order-${order.id}-${order.status}`,
      duration: alert.kind === "info" ? 5000 : 8000,
    });
  }
  // The guest state lists open and acknowledged requests; a request that drops out
  // of the list has been handled by staff.
  const current = new Map(next.requests.map((r) => [r.id, r.status]));
  for (const r of prev.requests) {
    const label = REQUEST_LABEL[r.type] ?? "Your request";
    const now = current.get(r.id);
    if (now === "acknowledged" && r.status === "open") {
      toast.info(
        r.type === "waiter" || r.type === "bill"
          ? `${label}: your server is on the way.`
          : `${label}: your server has seen your request.`,
        { id: `req-${r.id}-ack` },
      );
    } else if (now === undefined) {
      toast.success(`${label}: taken care of.`, { id: `req-${r.id}-done` });
    }
  }
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

function newKey() {
  return crypto.randomUUID();
}

export function GuestOrdering({
  tableToken,
  menu,
  currency,
  pricesIncludeTax,
  canOrder,
  allowBillRequest,
  header,
}: {
  tableToken: string;
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  canOrder: boolean;
  allowBillRequest: boolean;
  header: ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "joining" });
  const [state, setState] = useState<GuestState | null>(null);
  const [cart, updateCart] = useCart(tableToken);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [placing, setPlacing] = useState(false);
  const [celebration, setCelebration] = useState<{ number: string; foods: CelebrationFood[] } | null>(null);
  const endCelebration = useCallback(() => {
    setCelebration(null);
    setOrdersOpen(true);
  }, []);
  const [pin, setPin] = useState("");
  const idempotency = useRef<{ key: string; cart: string } | null>(null);

  const previous = useRef<GuestState | null>(null);
  const applyState = useCallback((data: Record<string, unknown>) => {
    const next = data as unknown as GuestState;
    announceChanges(previous.current, next);
    previous.current = next;
    setState(next);
    setPhase({ kind: "ready" });
  }, []);

  const handleJoin = useCallback(
    (res: Awaited<ReturnType<typeof postJson>>) => {
      if (res.ok) return applyState(res.data);
      const code = res.data.code as string | undefined;
      const message = (res.data.error as string) ?? "Something went wrong.";
      if (code === "session_not_open" || code === "invalid_pin")
        setPhase({
          kind: "pin",
          message: code === "invalid_pin" ? message : null,
        });
      else setPhase({ kind: "error", message });
    },
    [applyState],
  );
  const join = (withPin?: string) =>
    postJson("/api/public/session", { token: tableToken, pin: withPin || null })
      .then(handleJoin)
      .catch(() => setPhase({ kind: "error", message: "No connection." }));

  const refresh = useCallback(async () => {
    const res = await fetch("/api/public/session", { cache: "no-store" });
    if (res.status === 401) {
      setPhase({ kind: "ended" });
      return;
    }
    if (res.ok) applyState(await res.json());
  }, [applyState]);

  useEffect(() => {
    postJson("/api/public/session", { token: tableToken, pin: null })
      .then(handleJoin)
      .catch(() => setPhase({ kind: "error", message: "No connection." }));
  }, [tableToken, handleJoin]);

  // Live updates: realtime broadcast on the session's unguessable channel, plus
  // slow fallback polling (or faster polling if realtime is not yet connected)
  // and refetch on focus/reconnect so missed events are reconciled.
  const channel = state?.session.channel;
  const hasActive =
    Boolean(state?.orders.some((o) => ACTIVE.has(o.status))) ||
    state?.guest.status === "pending";
  const [realtimeReady, setRealtimeReady] = useState(false);
  useEffect(() => {
    if (!channel) return;
    const supabase = getSupabaseBrowserClient();
    const sub = supabase
      .channel(`session:${channel}`)
      .on("broadcast", { event: "*" }, ({ event }) => {
        if (event === "session_closed") setPhase({ kind: "ended" });
        else void refresh();
      })
      .subscribe((status) => {
        const connected = status === "SUBSCRIBED";
        setRealtimeReady(connected);
        if (connected) void refresh();
      });
    const onWake = () =>
      document.visibilityState === "visible" && void refresh();
    window.addEventListener("online", onWake);
    document.addEventListener("visibilitychange", onWake);
    const pollMs = realtimeReady
      ? hasActive ? 60_000 : 180_000
      : hasActive ? 15_000 : 60_000;
    const timer = window.setInterval(() => void refresh(), pollMs);
    return () => {
      setRealtimeReady(false);
      void supabase.removeChannel(sub);
      window.removeEventListener("online", onWake);
      document.removeEventListener("visibilitychange", onWake);
      window.clearInterval(timer);
    };
  }, [channel, hasActive, realtimeReady, refresh]);

  const placeOrder = async () => {
    if (!cart.length || placing) return;
    // Same cart → same key, so a retry after a network error can't create a second order.
    const signature = JSON.stringify([
      cart.map((l) => [l.key, l.quantity]),
      notes.trim(),
    ]);
    if (!idempotency.current || idempotency.current.cart !== signature)
      idempotency.current = { key: newKey(), cart: signature };
    setPlacing(true);
    try {
      const res = await postJson("/api/public/orders", {
        idempotencyKey: idempotency.current.key,
        notes: notes.trim() || undefined,
        items: cart.map((l) => ({
          menuItemId: l.itemId,
          variantId: l.variantId,
          quantity: l.quantity,
          addonIds: l.addonIds,
          instructions: l.instructions || undefined,
        })),
      });
      if (!res.ok) {
        toast.error(
          (res.data.error as string) ?? "Your order could not be placed.",
        );
        if (res.status === 401) setPhase({ kind: "ended" });
        return;
      }
      idempotency.current = null;
      const images = new Map(
        menu.categories.flatMap((c) => c.items).map((i) => [i.id, i.image?.url ?? null]),
      );
      setCelebration({
        number: String(res.data.order_number),
        foods: cart.map((l) => ({ name: l.name, imageUrl: images.get(l.itemId) ?? null })),
      });
      updateCart(() => []);
      setNotes("");
      setCartOpen(false);
      toast.success(
        `Order ${res.data.order_number as string} sent to the kitchen.`,
      );
      await refresh();
    } catch {
      toast.error(
        "No connection. Check your network and try again; you won't be charged twice.",
      );
    } finally {
      setPlacing(false);
    }
  };

  const sendRequest = async (type: string, label: string) => {
    try {
      const res = await postJson("/api/public/requests", { type });
      if (res.ok) toast.success(`${label}: your server has been notified.`);
      else
        toast.error(
          (res.data.error as string) ?? "Could not send the request.",
        );
      void refresh();
    } catch {
      toast.error("No connection. Please try again.");
    }
  };

  if (phase.kind === "pin") {
    return (
      <>
        {header}
        <form
          className="mx-auto grid max-w-xs gap-3 px-4 py-10 text-center"
          onSubmit={(e) => {
            e.preventDefault();
            void join(pin);
          }}
        >
          <h2 className="text-lg font-semibold">Enter your table PIN</h2>
          <p className="text-muted-foreground text-sm">
            Your server gives you a 4-digit PIN when they open your table.
          </p>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{4,6}"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            aria-label="Table PIN"
            className="text-center text-lg tracking-widest"
          />
          {phase.message && (
            <p className="text-destructive text-sm" role="alert">
              {phase.message}
            </p>
          )}
          <Button type="submit" disabled={pin.length < 4}>
            Join table
          </Button>
        </form>
        <GuestMenuView
          menu={menu}
          currency={currency}
          pricesIncludeTax={pricesIncludeTax}
        />
      </>
    );
  }

  const ready = phase.kind === "ready" && state;
  const approved = ready && state.guest.status === "approved";
  const ordering = Boolean(approved && canOrder);
  const myOrders = state?.orders ?? [];
  const openRequests = new Set(state?.requests.map((r) => r.type));

  return (
    <>
      {header}
      {phase.kind === "joining" && (
        <p
          className="text-muted-foreground flex items-center gap-2 px-4 text-sm"
          role="status"
        >
          <Loader2 className="size-4 animate-spin" /> Connecting to your table…
        </p>
      )}
      {phase.kind === "error" && (
        <p className="mx-4 rounded-md border p-3 text-sm" role="alert">
          {phase.message} You can still browse the menu.
        </p>
      )}
      {phase.kind === "ended" && (
        <p className="mx-4 rounded-md border p-3 text-sm" role="status">
          This table visit has ended. Thank you! Scan the QR code again to start
          a new one.
        </p>
      )}
      {ready && state.guest.status === "pending" && (
        <p
          className="mx-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          role="status"
        >
          Waiting for your server to approve this phone. You can browse the menu
          meanwhile.
        </p>
      )}

      <div className="pb-24">
        <GuestMenuView
          menu={menu}
          currency={currency}
          pricesIncludeTax={pricesIncludeTax}
          onAdd={
            ordering
              ? (line) => {
                  updateCart((c) => addLine(c, line));
                  toast.success(`${line.name} added.`);
                }
              : undefined
          }
        />
      </div>

      {ready && (
        <div className="glass-strong fixed inset-x-0 bottom-0 z-20 border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-2xl items-center gap-2.5 p-3">
            {approved && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon-lg"
                    className="size-11 rounded-xl"
                    aria-label="Ask for service"
                  >
                    <BellRing />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top">
                  {REQUESTS.filter(
                    (r) => r.type !== "bill" || allowBillRequest,
                  ).map((r) => (
                    <DropdownMenuItem
                      key={r.type}
                      disabled={openRequests.has(r.type)}
                      onSelect={() => void sendRequest(r.type, r.label)}
                    >
                      {r.label}
                      {openRequests.has(r.type) && (
                        <span className="text-muted-foreground ml-auto text-xs">
                          Requested
                        </span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {myOrders.length > 0 && (
              <Button
                variant="outline"
                size="lg"
                className="h-11 rounded-xl"
                onClick={() => setOrdersOpen(true)}
              >
                <ClipboardList /> Orders
                {myOrders.some((o) => ACTIVE.has(o.status)) && (
                  <span
                    className="bg-primary size-2 rounded-full"
                    aria-label="in progress"
                  />
                )}
              </Button>
            )}
            {ordering && (
              <motion.div
                key={cartCount(cart)}
                className="ml-auto flex flex-1"
                initial={cartCount(cart) > 0 ? { scale: 1.12, y: -6 } : false}
                animate={{ scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 12 }}
              >
              <Button
                size="lg"
                className="h-11 flex-1 rounded-xl font-semibold shadow-xs"
                style={cart.length > 0 ? { backgroundColor: "var(--brand)", color: "var(--brand-foreground)" } : undefined}
                disabled={cart.length === 0}
                onClick={() => setCartOpen(true)}
              >
                <ShoppingBag />{" "}
                {cartCount(cart) > 0
                  ? `${cartCount(cart)} · ${formatMoney(cartEstimate(cart), currency)}`
                  : "Cart is empty"}
              </Button>
              </motion.div>
            )}
          </div>
        </div>
      )}

      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[90dvh] max-w-2xl overflow-y-auto overscroll-contain rounded-t-2xl pb-[env(safe-area-inset-bottom)] *:shrink-0"
        >
          <SheetHeader className="pr-12">
            <SheetTitle className="font-display text-lg">Your order</SheetTitle>
            <SheetDescription>
              Check your items, then send them to the kitchen.
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 px-4 pb-6">
            <ul className="divide-y">
              {cart.map((l) => (
                <li key={l.key} className="flex gap-3 py-3">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">
                      {l.name}
                      {l.variantName && (
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          · {l.variantName}
                        </span>
                      )}
                    </p>
                    {l.addonNames.length > 0 && (
                      <p className="text-muted-foreground text-xs">
                        {l.addonNames.join(", ")}
                      </p>
                    )}
                    {l.instructions && (
                      <p className="text-muted-foreground text-xs italic">
                        “{l.instructions}”
                      </p>
                    )}
                    <p className="mt-1 tabular-nums">
                      {formatMoney(l.unitMinor * l.quantity, currency)}
                    </p>
                  </div>
                  <div className="flex items-center self-start rounded-md border">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        l.quantity === 1
                          ? `Remove ${l.name}`
                          : `Decrease ${l.name}`
                      }
                      onClick={() =>
                        updateCart((c) => setQuantity(c, l.key, l.quantity - 1))
                      }
                    >
                      {l.quantity === 1 ? <Trash2 /> : <Minus />}
                    </Button>
                    <span className="w-6 text-center text-sm tabular-nums">
                      {l.quantity}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Increase ${l.name}`}
                      disabled={l.quantity >= l.maxQuantity}
                      onClick={() =>
                        updateCart((c) => setQuantity(c, l.key, l.quantity + 1))
                      }
                    >
                      <Plus />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">
                Note for the kitchen (optional)
              </span>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                rows={2}
              />
            </label>
            <div className="flex justify-between text-sm">
              <span>Items</span>
              <span className="font-semibold tabular-nums">
                {formatMoney(cartEstimate(cart), currency)}
              </span>
            </div>
            <p className="text-muted-foreground text-xs">
              {pricesIncludeTax
                ? "Prices include tax."
                : "Tax is added to these prices."}{" "}
              Any service charge is added by the restaurant. The final amount is
              confirmed when you send the order.
            </p>
            <Button
              size="lg"
              disabled={placing || cart.length === 0}
              onClick={() => void placeOrder()}
            >
              {placing && <Loader2 className="animate-spin" />} Send order to
              kitchen
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={ordersOpen} onOpenChange={setOrdersOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[90dvh] max-w-2xl overflow-y-auto overscroll-contain rounded-t-2xl pb-[env(safe-area-inset-bottom)] *:shrink-0"
        >
          <SheetHeader className="pr-12">
            <SheetTitle className="font-display text-lg">Table orders</SheetTitle>
            <SheetDescription>
              Updates appear here automatically.
            </SheetDescription>
          </SheetHeader>
          <ul className="grid gap-4 px-4 pb-6">
            {myOrders.map((o) => (
              <li key={o.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    Order {o.number}{" "}
                    {!o.mine && (
                      <span className="text-muted-foreground font-normal">
                        (another phone)
                      </span>
                    )}
                  </p>
                  <Badge
                    variant={
                      o.status === "rejected" || o.status === "cancelled"
                        ? "destructive"
                        : ACTIVE.has(o.status)
                          ? "default"
                          : "secondary"
                    }
                  >
                    {ORDER_STATUS[o.status] ?? o.status}
                  </Badge>
                </div>
                {o.rejection_reason && (
                  <p className="text-muted-foreground mt-1 text-xs">
                    Reason: {o.rejection_reason}
                  </p>
                )}
                <ul className="mt-2 grid gap-1">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-2">
                      <span>
                        {i.quantity}× {i.name}
                        {i.variant && ` · ${i.variant}`}
                        {i.options.length > 0 && (
                          <span className="text-muted-foreground">
                            {" "}
                            ({i.options.join(", ")})
                          </span>
                        )}
                      </span>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        {ORDER_STATUS[
                          i.status === "pending" ? "placed" : i.status
                        ] ?? i.status}
                      </span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-2 grid grid-cols-2 gap-x-2 border-t pt-2 text-xs">
                  <dt>Items</dt>
                  <dd className="text-right tabular-nums">
                    {formatMoney(o.subtotal_minor, currency)}
                  </dd>
                  <dt>{o.prices_include_tax ? "Tax (included)" : "Tax"}</dt>
                  <dd className="text-right tabular-nums">
                    {formatMoney(o.tax_minor, currency)}
                  </dd>
                  {o.service_charge_minor > 0 && (
                    <>
                      <dt>Service charge</dt>
                      <dd className="text-right tabular-nums">
                        {formatMoney(o.service_charge_minor, currency)}
                      </dd>
                    </>
                  )}
                  <dt className="font-semibold">Total</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {formatMoney(o.total_minor, currency)}
                  </dd>
                </dl>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
      <OrderCelebration order={celebration} onDone={endCelebration} />
    </>
  );
}
