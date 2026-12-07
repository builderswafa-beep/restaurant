"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { playTone } from "../chime";
import { isUrgent, notificationHref } from "../shared";

type Row = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  branch_id: string | null;
  data: { actor_id?: string | null } | null;
};

/**
 * Dashboard bell. Listens for new notifications this user may see (Realtime applies
 * the same RLS as the database), pops up an alert for each one in the active branch,
 * chimes for alerts that need action, and keeps the unread count current.
 */
export function NotificationBell({
  slug,
  restaurantId,
  userId,
  activeBranchId,
  unreadCount,
}: {
  slug: string;
  restaurantId: string;
  userId: string;
  activeBranchId: string | null;
  unreadCount: number;
}) {
  const router = useRouter();
  const [extra, setExtra] = useState(0);
  const [base, setBase] = useState(unreadCount);
  // A new server count (after navigation or marking read) replaces the live tally.
  if (base !== unreadCount) {
    setBase(unreadCount);
    setExtra(0);
  }
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    const channel = supabase
      .channel(`notifications:${restaurantId}:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `restaurant_id=eq.${restaurantId}` },
        (payload) => {
          const n = payload.new as Row;
          if (seen.current.has(n.id)) return;
          seen.current.add(n.id);
          if (n.data?.actor_id === userId) return; // your own action
          setExtra((c) => c + 1);
          if (activeBranchId && n.branch_id && n.branch_id !== activeBranchId) return;
          const urgent = isUrgent(n.type);
          if (urgent) playTone("alert");
          else if (n.type === "payment.received") playTone("success");
          else if (n.type === "stock.low") playTone("error");
          const href = notificationHref(slug, n.type);
          const show = n.type === "stock.low" ? toast.warning : n.type === "payment.received" ? toast.success : toast.info;
          show(n.title, {
            id: n.id,
            description: n.body ?? undefined,
            duration: urgent ? 15_000 : 8_000,
            action: { label: "Open", onClick: () => router.push(href) },
          });
          // Screens such as Orders and Waiters refresh themselves; refresh the rest.
          router.refresh();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [restaurantId, userId, activeBranchId, slug, router]);

  const count = base + extra;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={`/dashboard/${slug}/notifications`}
          className="hover:bg-muted relative inline-flex rounded-md"
          aria-label={count ? `${count} unread notifications` : "Notifications"}
        >
          <Bell className="text-muted-foreground m-2 size-4" />
          {count > 0 && (
            <span className="bg-primary text-primary-foreground tabular absolute top-0.5 right-0.5 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Link>
      </TooltipTrigger>
      <TooltipContent>{count ? `${count} unread notifications` : "Notifications"}</TooltipContent>
    </Tooltip>
  );
}
