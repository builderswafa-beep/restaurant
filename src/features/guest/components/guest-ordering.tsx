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
  Check,
  ChefHat,
  ClipboardList,
  Clock,
  GlassWater,
  Hourglass,
  KeyRound,
  LifeBuoy,
  Loader2,
  Minus,
  PartyPopper,
  Plus,
  ReceiptText,
  ShoppingBag,
  Smartphone,
  Trash2,
  UserRound,
  Utensils,
  WifiOff,
  type LucideIcon,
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
import { useCloseOnBack, useGuestBackGuard } from "../back-guard";
import { useCart } from "../cart-store";
import type { GuestMenu, GuestOffer } from "../menu-data";
import {
  GuestBottomNav,
  GuestTopBar,
  scrollToId,
  type GuestInfo,
} from "./guest-home";
import { GuestMenuView } from "./guest-menu-view";
import {
  OrderCelebration,
  prefetchOrderAnimation,
  type CelebrationFood,
} from "./order-celebration";
import { GuestReview } from "./guest-review";
import { GuestAccountInvite } from "@/features/customer-account/components/guest-account-invite";
import { PayNowSheet, type PayNowOrder } from "./pay-now-sheet";
import { GuestPayStrip } from "./guest-pay-strip";
import { GuestBillCard, type GuestBill, type GuestUpi } from "./guest-upi-pay";
import {
  PAY_METHOD_LABEL,
  PaymentChoice,
  type PaymentChoiceValue,
} from "./payment-choice";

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
  pay_timing: "now" | "later" | null;
  pay_method: string | null;
  pay_status?: "pending" | "claimed" | null;
  paid?: boolean;
  items: OrderItem[];
};
type GuestState = {
  guest: { id: string; status: "pending" | "approved" };
  session: { id: string; channel: string; status: string };
  bill_paid?: boolean;
  bill?: GuestBill | null;
  upi?: GuestUpi | null;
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
const ORDER_ALERT: Record<
  string,
  { kind: "info" | "success" | "error"; text: string }
> = {
  accepted: { kind: "info", text: "has been accepted by the kitchen." },
  preparing: { kind: "info", text: "is being prepared." },
  partially_ready: { kind: "info", text: "is partly ready." },
  ready: { kind: "success", text: "is ready and on its way to your table." },
  served: { kind: "success", text: "has been served. Enjoy your meal!" },
  rejected: { kind: "error", text: "could not be accepted." },
  cancelled: { kind: "error", text: "was cancelled." },
};
const REQUEST_ICON: Record<string, LucideIcon> = {
  waiter: UserRound,
  water: GlassWater,
  cutlery: Utensils,
  assistance: LifeBuoy,
  bill: ReceiptText,
};

// Progress tracker steps for an order (display only).
const STEPS = [
  { key: "placed", label: "Sent" },
  { key: "accepted", label: "Accepted" },
  { key: "preparing", label: "Cooking" },
  { key: "ready", label: "Ready" },
  { key: "served", label: "Served" },
] as const;
const STEP_INDEX: Record<string, number> = {
  placed: 0,
  accepted: 1,
  preparing: 2,
  partially_ready: 2,
  ready: 3,
  served: 4,
  completed: 4,
};

function timeLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function OrderProgress({ status }: { status: string }) {
  const current = STEP_INDEX[status] ?? 0;
  return (
    <ol className="mt-3 grid grid-cols-5 gap-1" aria-label="Order progress">
      {STEPS.map((step, i) => {
        const done = i < current || (i === current && current === 4);
        const active = i === current && current < 4;
        return (
          <li key={step.key} className="flex flex-col items-center gap-1.5">
            <div className="relative flex w-full items-center">
              {i > 0 && (
                <span
                  aria-hidden
                  className="absolute top-1/2 right-1/2 h-0.5 w-[calc(100%+0.25rem)] -translate-y-1/2"
                  style={{
                    backgroundColor:
                      i <= current
                        ? "var(--brand)"
                        : "color-mix(in oklch, var(--foreground) 22%, transparent)",
                  }}
                />
              )}
              <span
                className={`relative z-10 mx-auto flex size-6 items-center justify-center rounded-full border-2 text-[10px] font-bold ${
                  done || active
                    ? "text-white"
                    : "text-muted-foreground bg-card"
                }`}
                style={
                  done || active
                    ? {
                        backgroundColor: "var(--brand)",
                        borderColor: "var(--brand)",
                      }
                    : undefined
                }
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                {active && (
                  <span
                    aria-hidden
                    className="absolute inset-0 animate-ping rounded-full opacity-40 motion-reduce:hidden"
                    style={{ backgroundColor: "var(--brand)" }}
                  />
                )}
              </span>
            </div>
            <span
              className={`text-[10px] leading-none ${
                active ? "font-semibold" : "text-muted-foreground"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StatusCard({
  icon: Icon,
  tone = "default",
  spin = false,
  children,
  role = "status",
}: {
  icon: LucideIcon;
  tone?: "default" | "warning" | "error";
  spin?: boolean;
  children: ReactNode;
  role?: "status" | "alert";
}) {
  const toneClass =
    tone === "warning"
      ? "border-warning/30 bg-warning-muted text-warning"
      : tone === "error"
        ? "border-destructive/30 bg-destructive-muted text-destructive"
        : "glass text-foreground";
  return (
    <div
      className={`mx-4 mb-3 flex items-start gap-3 rounded-2xl border p-3.5 text-sm ${toneClass}`}
      role={role}
    >
      <span className="bg-background/50 flex size-8 shrink-0 items-center justify-center rounded-full">
        <Icon className={`size-4 ${spin ? "animate-spin" : ""}`} />
      </span>
      <div className="min-w-0 flex-1 pt-1.5 leading-snug">{children}</div>
    </div>
  );
}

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
    const reason =
      order.status === "rejected" && order.rejection_reason
        ? ` ${order.rejection_reason}`
        : "";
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
  info,
  offers,
}: {
  tableToken: string;
  menu: GuestMenu;
  currency: string;
  pricesIncludeTax: boolean;
  canOrder: boolean;
  allowBillRequest: boolean;
  info: GuestInfo;
  offers: GuestOffer[];
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "joining" });
  const [inviteOpen, setInviteOpen] = useState(false);
  const inviteKey = `dineos-account-invite:${tableToken}`;
  const showInvite = useCallback(() => {
    if (!info.restaurantSlug) return;
    try {
      if (sessionStorage.getItem(inviteKey)) return;
      sessionStorage.setItem(inviteKey, "1");
    } catch {
      /* private mode: show it anyway */
    }
    setInviteOpen(true);
  }, [info.restaurantSlug, inviteKey]);
  const [state, setState] = useState<GuestState | null>(null);
  const [cart, updateCart] = useCart(tableToken);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [notes, setNotes] = useState("");
  // Kept for the whole visit so the next order starts with the same answer.
  const [payment, setPayment] = useState<PaymentChoiceValue>({
    timing: null,
    method: null,
  });
  const paymentChosen = Boolean(payment.timing && payment.method);
  const [placing, setPlacing] = useState(false);
  const [celebration, setCelebration] = useState<{
    number: string;
    foods: CelebrationFood[];
  } | null>(null);
  // "Pay now" orders open the payment popup straight away instead of the celebration.
  const [payNow, setPayNow] = useState<PayNowOrder | null>(null);
  const payNowRef = useRef<PayNowOrder | null>(null);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    payNowRef.current = payNow;
  }, [payNow]);
  // "I've paid" asks staff to check and record it; closing without paying tells
  // staff the payment is still pending. Either way the guest page keeps track.
  const closePayNow = useCallback((paid: boolean) => {
    const current = payNowRef.current;
    setPayNow(null);
    if (!current) return;
    if (current.fresh) setOrdersOpen(true);
    void Promise.all(
      current.ids.map((orderId) => postJson("/api/public/payment-status", { orderId, paid })),
    )
      .then((results) => {
        const failed = results.find((r) => !r.ok);
        if (failed) {
          toast.error((failed.data.error as string) ?? "Couldn't update your payment. Please tell your server.");
        } else if (paid) {
          toast.success("Thanks! Your server will confirm the payment.");
        } else {
          toast("Payment pending. Your server has been told. Tap Pay at the bottom any time.");
        }
        return refreshRef.current?.();
      })
      .catch(() => toast.error("No connection. Please tell your server about the payment."));
  }, []);
  const endCelebration = useCallback(() => {
    setCelebration(null);
    setOrdersOpen(true);
  }, []);
  const [pin, setPin] = useState("");
  // Phone Back closes popups first, then asks before leaving the menu.
  useGuestBackGuard(() =>
    toast("Press back again to leave the menu.", { duration: 2500 }),
  );
  useCloseOnBack(cartOpen, () => setCartOpen(false));
  // Load the order animation while the guest reviews the cart.
  useEffect(() => {
    if (cartOpen) prefetchOrderAnimation().catch(() => {});
  }, [cartOpen]);
  // Removing the last dish closes the cart instead of leaving an empty order open.
  if (cartOpen && cart.length === 0) setCartOpen(false);
  useCloseOnBack(ordersOpen, () => setOrdersOpen(false));
  useCloseOnBack(celebration !== null, () => setCelebration(null));
  useCloseOnBack(payNow !== null, () => closePayNow(false));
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
    refreshRef.current = refresh;
  }, [refresh]);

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
      ? hasActive
        ? 60_000
        : 180_000
      : hasActive
        ? 15_000
        : 60_000;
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
    if (!payment.timing || !payment.method) {
      toast.error("Please choose when and how you'll pay.");
      return;
    }
    // Same cart → same key, so a retry after a network error can't create a second order.
    const signature = JSON.stringify([
      cart.map((l) => [l.key, l.quantity]),
      notes.trim(),
      payment,
    ]);
    if (!idempotency.current || idempotency.current.cart !== signature)
      idempotency.current = { key: newKey(), cart: signature };
    setPlacing(true);
    try {
      const res = await postJson("/api/public/orders", {
        idempotencyKey: idempotency.current.key,
        notes: notes.trim() || undefined,
        payment: { timing: payment.timing, method: payment.method },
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
        menu.categories
          .flatMap((c) => c.items)
          .map((i) => [i.id, i.image?.url ?? null]),
      );
      if (payment.timing === "now") {
        setPayNow({
          ids: [String(res.data.order_id)],
          number: String(res.data.order_number),
          totalMinor: Number(res.data.total_minor),
          method: payment.method,
          fresh: true,
        });
      } else setCelebration({
        number: String(res.data.order_number),
        foods: cart.map((l) => ({
          name: l.name,
          imageUrl: images.get(l.itemId) ?? null,
        })),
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
        <GuestTopBar info={info} activeOrders={0} cartCount={0} />
        <form
          className="glass shadow-elev-2 mx-4 my-4 grid gap-3 rounded-3xl p-6 text-center sm:mx-auto sm:max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void join(pin);
          }}
        >
          <span
            aria-hidden
            className="mx-auto flex size-12 items-center justify-center rounded-2xl text-white"
            style={{ backgroundColor: "var(--brand)" }}
          >
            <KeyRound className="size-5" />
          </span>
          <h2 className="font-display text-xl font-bold tracking-tight">
            Enter your table PIN
          </h2>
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
            placeholder="• • • •"
            className="h-14 rounded-2xl text-center font-mono text-2xl font-semibold tracking-[0.5em]"
          />
          {phase.message && (
            <p className="text-destructive text-sm" role="alert">
              {phase.message}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            className="h-12 rounded-2xl font-semibold"
            disabled={pin.length < 4}
          >
            Join table
          </Button>
        </form>
        <GuestMenuView
          menu={menu}
          currency={currency}
          pricesIncludeTax={pricesIncludeTax}
          offers={offers}
        />
      </>
    );
  }

  const ready = phase.kind === "ready" && state;
  const approved = ready && state.guest.status === "approved";
  const ordering = Boolean(approved && canOrder);
  const myOrders = state?.orders ?? [];
  const openRequests = new Set(state?.requests.map((r) => r.type));
  // This phone's orders: running total, and pay-now orders not yet paid.
  const mineLive = myOrders.filter((o) => o.mine && o.status !== "rejected" && o.status !== "cancelled");
  const myTotal = mineLive.reduce((sum, o) => sum + Number(o.total_minor), 0);
  const unpaidNow = mineLive.filter((o) => o.pay_timing === "now" && !o.paid);
  const pendingOrders = unpaidNow.filter((o) => o.pay_status !== "claimed");
  const pendingMinor = pendingOrders.reduce((sum, o) => sum + Number(o.total_minor), 0);
  const checkingMinor = unpaidNow
    .filter((o) => o.pay_status === "claimed")
    .reduce((sum, o) => sum + Number(o.total_minor), 0);
  const showStrip = Boolean(ready && mineLive.length > 0 && payNow === null);
  const payPending = () => {
    if (pendingOrders.length === 0) return;
    const ordered = [...pendingOrders].reverse(); // oldest first
    setPayNow({
      ids: ordered.map((o) => o.id),
      number: ordered.map((o) => o.number).join(", "),
      totalMinor: pendingMinor,
      method: (pendingOrders[0].pay_method ?? "cash") as PayNowOrder["method"],
      fresh: false,
    });
  };

  return (
    <>
      <GuestTopBar
        info={info}
        activeOrders={myOrders.filter((o) => ACTIVE.has(o.status)).length}
        onOrders={myOrders.length > 0 ? () => setOrdersOpen(true) : undefined}
        cartCount={ordering ? cartCount(cart) : 0}
        onCart={
          ordering
            ? () =>
                cart.length > 0 ? setCartOpen(true) : scrollToId("full-menu")
            : undefined
        }
      />
      {phase.kind === "joining" && (
        <StatusCard icon={Loader2} spin>
          <span className="text-muted-foreground">
            Connecting to your table…
          </span>
        </StatusCard>
      )}
      {phase.kind === "error" && (
        <StatusCard icon={WifiOff} tone="error" role="alert">
          {phase.message} You can still browse the menu.
        </StatusCard>
      )}
      {phase.kind === "ended" && (
        <StatusCard icon={PartyPopper}>
          This table visit has ended. Thank you! Scan the QR code again to start
          a new one.
        </StatusCard>
      )}
      {(phase.kind === "ended" || phase.kind === "ready") && (
        <GuestReview
          checkKey={`${phase.kind}-${state?.bill_paid ? 1 : 0}`}
          restaurantName={info.restaurantName}
          onFinished={showInvite}
        />
      )}
      {info.restaurantSlug && (
        <GuestAccountInvite
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          slug={info.restaurantSlug}
          restaurantName={info.restaurantName}
          currency={currency}
        />
      )}
      {ready && state.bill && state.bill.due_minor > 0 && (
        <GuestBillCard bill={state.bill} upi={state.upi ?? null} />
      )}
      {ready &&
        !state.bill &&
        state.upi &&
        state.orders.some((o) => o.mine && o.pay_method === "upi" && o.status !== "rejected" && o.status !== "cancelled") && (
          <StatusCard icon={Smartphone}>
            You chose UPI. When your server sends the bill, a <strong>Pay with UPI</strong> button appears here.
          </StatusCard>
        )}
      {ready && state.guest.status === "pending" && (
        <StatusCard icon={Hourglass} tone="warning">
          Waiting for your server to approve this phone. You can browse the menu
          meanwhile.
        </StatusCard>
      )}

      <div className={showStrip ? "pb-44" : "pb-32"}>
        <GuestMenuView
          menu={menu}
          currency={currency}
          pricesIncludeTax={pricesIncludeTax}
          offers={offers}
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

      <GuestBottomNav
        top={
          showStrip ? (
            <GuestPayStrip
              currency={currency}
              totalMinor={myTotal}
              orderCount={mineLive.length}
              pendingMinor={pendingMinor}
              checkingMinor={checkingMinor}
              onOrders={() => setOrdersOpen(true)}
              onPay={payPending}
            />
          ) : undefined
        }
        hasOffers={offers.length > 0}
        cartCount={ordering ? cartCount(cart) : 0}
        cartTotal={
          ordering && cart.length > 0
            ? formatMoney(cartEstimate(cart), currency)
            : null
        }
        onCart={ordering ? () => setCartOpen(true) : undefined}
        service={
          approved ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
                  aria-label="Ask for service"
                >
                  <BellRing className="text-muted-foreground size-5" />
                  <span className="text-muted-foreground">Waiter</span>
                  {openRequests.size > 0 && (
                    <span
                      aria-hidden
                      className="absolute top-2.5 right-[calc(50%-14px)] size-2 rounded-full"
                      style={{ backgroundColor: "var(--brand)" }}
                    />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                side="top"
                sideOffset={12}
                className="w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl p-1.5"
              >
                {REQUESTS.filter(
                  (r) => r.type !== "bill" || allowBillRequest,
                ).map((r) => {
                  const Icon = REQUEST_ICON[r.type] ?? BellRing;
                  const requested = openRequests.has(r.type);
                  return (
                    <DropdownMenuItem
                      key={r.type}
                      disabled={requested}
                      onSelect={() => void sendRequest(r.type, r.label)}
                      className="gap-3 rounded-xl px-2.5 py-2.5"
                    >
                      <span className="bg-muted flex size-8 items-center justify-center rounded-lg">
                        <Icon className="size-4" />
                      </span>
                      <span className="font-medium whitespace-nowrap">
                        {r.label}
                      </span>
                      {requested && (
                        <span className="text-muted-foreground ml-auto flex items-center gap-1 text-xs">
                          <Check className="size-3" /> Requested
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />

      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[90dvh] max-w-2xl gap-0 overflow-y-auto overscroll-contain rounded-t-3xl p-0 *:shrink-0"
        >
          <SheetHeader className="px-5 pt-5 pr-12">
            <SheetTitle className="font-display flex items-center gap-2 text-xl">
              <ShoppingBag
                className="size-5"
                style={{ color: "var(--brand)" }}
              />
              Your order
            </SheetTitle>
            <SheetDescription>
              Check your items, then send them to the kitchen.
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-3 px-4 pt-2 pb-4">
            <ul className="grid gap-2">
              {cart.map((l) => (
                <li
                  key={l.key}
                  className="bg-card/70 flex gap-3 rounded-2xl border p-3"
                >
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">
                      {l.name}
                      {l.variantName && (
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          · {l.variantName}
                        </span>
                      )}
                    </p>
                    {l.addonNames.length > 0 && (
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        {l.addonNames.join(", ")}
                      </p>
                    )}
                    {l.instructions && (
                      <p className="text-muted-foreground mt-0.5 text-xs italic">
                        “{l.instructions}”
                      </p>
                    )}
                    <p className="mt-1.5 font-semibold tabular-nums">
                      {formatMoney(l.unitMinor * l.quantity, currency)}
                    </p>
                  </div>
                  <div className="bg-background/70 flex items-center self-center rounded-full border p-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-full"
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
                    <span className="w-7 text-center text-sm font-semibold tabular-nums">
                      {l.quantity}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-full"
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
            <PaymentChoice
              value={payment}
              onChange={setPayment}
              canCallForBill={allowBillRequest}
            />
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">
                Note for the kitchen (optional)
              </span>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                rows={2}
                className="rounded-xl"
              />
            </label>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {pricesIncludeTax
                ? "Prices include tax."
                : "Tax is added to these prices."}{" "}
              Any service charge is added by the restaurant. The final amount is
              confirmed when you send the order.
            </p>
          </div>
          <div className="glass-strong sticky bottom-0 grid gap-3 border-x-0 border-b-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-muted-foreground">
                {cartCount(cart)} {cartCount(cart) === 1 ? "item" : "items"}
              </span>
              <span className="font-display text-xl font-bold tabular-nums">
                {formatMoney(cartEstimate(cart), currency)}
              </span>
            </div>
            <Button
              size="lg"
              className="shadow-elev-2 h-12 rounded-2xl text-base font-semibold"
              style={{
                background:
                  "linear-gradient(135deg, var(--brand), color-mix(in oklch, var(--brand) 70%, black))",
                color: "var(--brand-foreground)",
              }}
              disabled={placing || cart.length === 0 || !paymentChosen}
              onClick={() => void placeOrder()}
            >
              {placing ? <Loader2 className="animate-spin" /> : <ChefHat />}{" "}
              {paymentChosen ? "Send order to kitchen" : "Choose how you'll pay"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={ordersOpen} onOpenChange={setOrdersOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[90dvh] max-w-2xl gap-0 overflow-y-auto overscroll-contain rounded-t-3xl p-0 pb-[env(safe-area-inset-bottom)] *:shrink-0"
        >
          <SheetHeader className="px-5 pt-5 pr-12">
            <SheetTitle className="font-display flex items-center gap-2 text-xl">
              <ClipboardList
                className="size-5"
                style={{ color: "var(--brand)" }}
              />
              Table orders
            </SheetTitle>
            <SheetDescription>
              Updates appear here automatically.
            </SheetDescription>
          </SheetHeader>
          <ul className="grid gap-3 px-4 pt-2 pb-6">
            {myOrders.map((o) => {
              const failed =
                o.status === "rejected" || o.status === "cancelled";
              const placedAt = timeLabel(o.placed_at);
              const readyAt = ACTIVE.has(o.status)
                ? timeLabel(o.estimated_ready_at)
                : null;
              return (
                <li
                  key={o.id}
                  className={`rounded-2xl border p-4 text-sm ${
                    failed
                      ? "border-destructive/30 bg-destructive-muted/40"
                      : "bg-card/70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-base font-bold">
                        Order #{o.number}
                      </p>
                      <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                        {placedAt && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" /> {placedAt}
                          </span>
                        )}
                        {!o.mine && <span>Another phone</span>}
                        {o.pay_timing && o.pay_method && (
                          <span>
                            {o.pay_timing === "now" ? "Paying now" : "Paying at the end"}{" "}
                            · {PAY_METHOD_LABEL[o.pay_method] ?? o.pay_method}
                          </span>
                        )}
                      </p>
                    </div>
                    <Badge
                      variant={
                        failed
                          ? "destructive"
                          : ACTIVE.has(o.status)
                            ? "default"
                            : "secondary"
                      }
                      className="rounded-full"
                    >
                      {ORDER_STATUS[o.status] ?? o.status}
                    </Badge>
                  </div>
                  {!failed && <OrderProgress status={o.status} />}
                  {readyAt && (
                    <p className="bg-muted/60 mt-3 flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium">
                      <Hourglass className="size-3.5" /> Expected around{" "}
                      {readyAt}
                    </p>
                  )}
                  {o.rejection_reason && (
                    <p className="text-destructive mt-2 text-xs">
                      Reason: {o.rejection_reason}
                    </p>
                  )}
                  <ul className="mt-3 grid gap-1.5">
                    {o.items.map((i) => (
                      <li key={i.id} className="flex justify-between gap-2">
                        <span>
                          <span className="font-semibold tabular-nums">
                            {i.quantity}×
                          </span>{" "}
                          {i.name}
                          {i.variant && ` · ${i.variant}`}
                          {i.options.length > 0 && (
                            <span className="text-muted-foreground">
                              {" "}
                              ({i.options.join(", ")})
                            </span>
                          )}
                        </span>
                        <span className="bg-muted text-muted-foreground h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px]">
                          {ORDER_STATUS[
                            i.status === "pending" ? "placed" : i.status
                          ] ?? i.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 border-t border-dashed pt-3 text-xs">
                    <dt className="text-muted-foreground">Items</dt>
                    <dd className="text-right tabular-nums">
                      {formatMoney(o.subtotal_minor, currency)}
                    </dd>
                    <dt className="text-muted-foreground">
                      {o.prices_include_tax ? "Tax (included)" : "Tax"}
                    </dt>
                    <dd className="text-right tabular-nums">
                      {formatMoney(o.tax_minor, currency)}
                    </dd>
                    {o.service_charge_minor > 0 && (
                      <>
                        <dt className="text-muted-foreground">
                          Service charge
                        </dt>
                        <dd className="text-right tabular-nums">
                          {formatMoney(o.service_charge_minor, currency)}
                        </dd>
                      </>
                    )}
                    <dt className="pt-1 text-sm font-semibold">Total</dt>
                    <dd className="pt-1 text-right text-sm font-bold tabular-nums">
                      {formatMoney(o.total_minor, currency)}
                    </dd>
                  </dl>
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>
      <OrderCelebration order={celebration} onDone={endCelebration} />
      <PayNowSheet
        order={payNow}
        currency={currency}
        upi={state?.upi ?? null}
        serverComing={allowBillRequest}
        onClose={closePayNow}
      />
    </>
  );
}
