"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Gift, Lock, RotateCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { scratchLoyaltyPillAction } from "../actions";
import type { ScratchCardState } from "../types";

const PILL_POSITIONS = [
  { round: 1, leftPct: 16.1 },
  { round: 2, leftPct: 33.1 },
  { round: 3, leftPct: 50.0 },
  { round: 4, leftPct: 66.9 },
  { round: 5, leftPct: 83.9 },
] as const;

const PILL_TOP_PCT = 57.5;
const PILL_WIDTH_PCT = 15.1;

type ScratchPillProps = {
  round: number;
  leftPct: number;
  unlocked: boolean;
  scratched: boolean;
  pointsPerPill: number;
  busy: boolean;
  onScratchComplete: (round: number) => void;
};

function ScratchPill({
  round,
  leftPct,
  unlocked,
  scratched,
  pointsPerPill,
  busy,
  onScratchComplete,
}: ScratchPillProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const completedRef = useRef(scratched);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    completedRef.current = scratched;
  }, [scratched]);

  const paintFoil = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 160;
    canvas.width = size;
    canvas.height = size;

    ctx.globalCompositeOperation = "source-over";
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, "#d7d9de");
    grad.addColorStop(0.35, "#f3f4f6");
    grad.addColorStop(0.55, "#b7bcc4");
    grad.addColorStop(0.8, "#e5e7eb");
    grad.addColorStop(1, "#9ca3af");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle brushed-metal diagonal lines
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1;
    for (let i = -size; i < size * 2; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - size, size);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(31, 41, 55, 0.72)";
    ctx.font = "700 18px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SCRATCH", size / 2, size / 2 - 8);
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText(`#${round}`, size / 2, size / 2 + 14);
  }, [round]);

  useEffect(() => {
    if (unlocked && !scratched) {
      paintFoil();
    }
  }, [unlocked, scratched, paintFoil]);

  const checkProgressAndFinish = useCallback(() => {
    if (completedRef.current || busy) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let cleared = 0;
    const totalPixels = canvas.width * canvas.height;
    // Sample every 4th pixel for fast, smooth calculation
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] < 128) cleared++;
    }
    const ratio = cleared / (totalPixels / 4);
    if (ratio >= 0.35) {
      completedRef.current = true;
      setFading(true);
      onScratchComplete(round);
    }
  }, [busy, onScratchComplete, round]);

  const scratchAt = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || completedRef.current) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;

    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!unlocked || scratched || busy || completedRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    scratchAt(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || completedRef.current) return;
    scratchAt(e.clientX, e.clientY);
    checkProgressAndFinish();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    checkProgressAndFinish();
  };

  const handleQuickReveal = () => {
    if (!unlocked) {
      toast.info(`Pay for visit ${round} on this card to unlock this circle.`);
      return;
    }
    if (scratched || busy || completedRef.current) return;
    completedRef.current = true;
    setFading(true);
    onScratchComplete(round);
  };

  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
      style={{
        left: `${leftPct}%`,
        top: `${PILL_TOP_PCT}%`,
        width: `${PILL_WIDTH_PCT}%`,
        aspectRatio: "1 / 1",
      }}
    >
      {/* Revealed interior: golden gift + 100 points */}
      <div
        className={cn(
          "relative flex size-full flex-col items-center justify-center overflow-hidden rounded-full border-2 border-amber-400/90 text-center shadow-inner",
          "bg-[radial-gradient(circle_at_center,#4a3208_0%,#1c1304_70%,#0b0803_100%)]",
        )}
      >
        <Gift className="size-[34%] text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]" aria-hidden />
        <span className="mt-0.5 text-[clamp(9px,2.3vw,13px)] leading-none font-extrabold tracking-tight text-amber-200 tabular-nums">
          {pointsPerPill} pts
        </span>
      </div>

      {/* Unscratched / Locked overlay */}
      {!scratched && (
        unlocked ? (
          <div className="absolute inset-0 overflow-hidden rounded-full">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              aria-label={`Scratch round ${round} to reveal ${pointsPerPill} points`}
              className={cn(
                "size-full cursor-grab touch-none rounded-full transition-opacity duration-300 active:cursor-grabbing",
                fading && "pointer-events-none opacity-0",
              )}
            />
            <button
              type="button"
              onClick={handleQuickReveal}
              disabled={busy}
              className="sr-only focus:not-sr-only focus:absolute focus:inset-0 focus:rounded-full focus:bg-black/80 focus:text-xs focus:font-semibold focus:text-amber-300"
            >
              Reveal round {round}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleQuickReveal}
            aria-label={`Circle ${round} locked. Pay for visit ${round} on this card to unlock it.`}
            className="absolute inset-0 flex flex-col items-center justify-center rounded-full bg-zinc-900/45 text-white/85 backdrop-blur-[1px] transition hover:bg-zinc-900/55"
          >
            <Lock className="size-[32%] drop-shadow" aria-hidden />
            <span className="mt-0.5 text-[clamp(8px,1.9vw,10px)] font-semibold tracking-wider uppercase opacity-90">
              Visit {round}
            </span>
          </button>
        )
      )}
    </div>
  );
}

export function LoyaltyScratchCard({
  slug,
  initial,
  onPointsUpdated,
}: {
  slug: string;
  initial: ScratchCardState;
  onPointsUpdated?: (newTotalPoints: number) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [serverOverride, setServerOverride] = useState<{
    paidDinings: number;
    scratchedRounds: number[];
    rewardUnlocked: boolean;
  } | null>(null);
  const paidDinings = Math.max(initial.paid_dinings, serverOverride?.paidDinings ?? 0);
  const scratchedRounds = Array.from(
    new Set([...initial.scratched_rounds, ...(serverOverride?.scratchedRounds ?? [])]),
  ).sort((a, b) => a - b);
  const allScratched = scratchedRounds.length >= 5;
  const rewardUnlocked = initial.reward_unlocked || Boolean(serverOverride?.rewardUnlocked);
  const rewardTitle = initial.reward_title ?? "Your reward";
  const [isFlipped, setIsFlipped] = useState(initial.reward_unlocked);

  const handleScratchComplete = (round: number) => {
    startTransition(async () => {
      const res = await scratchLoyaltyPillAction(slug, round);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setServerOverride({
        paidDinings: res.data.paid_dinings,
        scratchedRounds: res.data.scratched_rounds,
        rewardUnlocked: res.data.reward_unlocked,
      });
      onPointsUpdated?.(res.data.loyalty_points);

      if (res.data.newly_scratched) {
        toast.success(res.message ?? `+${res.data.points_awarded} points added!`);
      }

      if (res.data.newly_scratched && res.data.reward_unlocked) {
        setTimeout(() => {
          setIsFlipped(true);
          toast.success(`You unlocked ${res.data.reward_title ?? "your reward"}! Show this card to the staff.`);
        }, 450);
      }

      router.refresh();
    });
  };

  const unlockedCount = Math.min(5, paidDinings);
  const readyToScratch = Math.max(0, unlockedCount - scratchedRounds.length);

  return (
    <section aria-label="Loyalty scratch card" className="grid gap-3">
      {/* 3D Flip Container */}
      <div className="relative w-full" style={{ perspective: "1200px" }}>
        <div
          className="relative w-full transition-transform duration-700 ease-out motion-reduce:transition-none"
          style={{
            aspectRatio: "1024 / 524",
            transformStyle: "preserve-3d",
            transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
          }}
        >
          {/* Front: Loyalty Card with 5 Scratch Pills */}
          <div
            className="shadow-elev-2 absolute inset-0 overflow-hidden rounded-3xl border border-amber-500/35 bg-black"
            style={{ backfaceVisibility: "hidden" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/loyalty-card-front.jpg"
              alt={`Loyalty card: scratch 5 circles to unlock ${rewardTitle}`}
              className="pointer-events-none size-full object-cover select-none"
              draggable={false}
            />
            {PILL_POSITIONS.map(({ round, leftPct }) => (
              <ScratchPill
                key={round}
                round={round}
                leftPct={leftPct}
                unlocked={paidDinings >= round}
                scratched={scratchedRounds.includes(round)}
                pointsPerPill={initial.points_per_pill}
                busy={pending}
                onScratchComplete={handleScratchComplete}
              />
            ))}
          </div>

          {/* Back: the owner's reward */}
          <div
            className="shadow-elev-2 absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden rounded-3xl border border-amber-500/50 p-6 text-center"
            style={{
              backfaceVisibility: "hidden",
              transform: "rotateY(180deg)",
              background: "radial-gradient(circle at 50% 30%, #3b2a08 0%, #120c02 65%, #050301 100%)",
            }}
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-black/50 px-3 py-1 text-[11px] font-semibold tracking-wide text-amber-200 uppercase">
              <Sparkles className="size-3.5 text-amber-400" aria-hidden />
              {rewardUnlocked ? "Reward unlocked" : "Your reward"}
            </span>
            <Gift className="size-10 text-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.55)]" aria-hidden />
            <p className="font-display text-[clamp(18px,5vw,30px)] leading-tight font-bold text-amber-100">{rewardTitle}</p>
            {initial.reward_note && <p className="max-w-sm text-[clamp(11px,2.8vw,14px)] text-amber-100/75">{initial.reward_note}</p>}
            <p className="text-[clamp(10px,2.5vw,12px)] text-amber-100/60">
              {rewardUnlocked ? "Show this card to the staff to claim it." : "Scratch all 5 circles to unlock it."}
            </p>
          </div>
        </div>
      </div>

      {/* Status & Flip Controls */}
      <div className="bg-card flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs">
        <p className="text-muted-foreground">
          {rewardUnlocked ? (
            <span className="font-medium text-amber-600 dark:text-amber-400">
              Card {initial.cycle} complete · Show it to the staff to get {rewardTitle}. A new card starts once they hand it over.
            </span>
          ) : readyToScratch > 0 ? (
            <span className="text-foreground font-medium">
              {readyToScratch} {readyToScratch === 1 ? "circle" : "circles"} ready · Scratch to get {initial.points_per_pill} points each
            </span>
          ) : (
            <span>
              {scratchedRounds.length}/5 scratched · Each paid visit unlocks a circle. 5 circles unlock {rewardTitle}.
            </span>
          )}
        </p>

        {(allScratched || rewardUnlocked) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsFlipped((f) => !f)}
            className="h-7 gap-1.5 rounded-full text-xs"
          >
            <RotateCw className="size-3" aria-hidden />
            {isFlipped ? "Show card" : "Show reward"}
          </Button>
        )}
      </div>
    </section>
  );
}
