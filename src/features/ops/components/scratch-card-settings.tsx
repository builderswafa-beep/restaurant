"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ScratchCardConfig } from "@/features/customer-account/scratch-config";
import { updateScratchCardAction } from "../crm-actions";

/** Owner settings for the 5-circle scratch card members see on their account page. */
export function ScratchCardSettings({ slug, config, loyaltyOn }: { slug: string; config: ScratchCardConfig; loyaltyOn: boolean }) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [points, setPoints] = useState(String(config.points_per_round));
  const [title, setTitle] = useState(config.reward_title ?? "");
  const [note, setNote] = useState(config.reward_note ?? "");
  const [pending, start] = useTransition();
  const n = Number(points);

  function save() {
    start(async () => {
      const res = await updateScratchCardAction(slug, { enabled, pointsPerRound: n, rewardTitle: title, rewardNote: note });
      if (!res.ok) toast.error(res.error);
      else toast.success(res.message);
    });
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Scratch Card</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Members see a card with 5 circles on their account page. Each paid bill unlocks a circle; scratching it adds the points
          below. After 5 circles they unlock your reward. Staff hand it over from the customer&apos;s panel on the Customers page, and a
          new card starts.
        </p>
        {!loyaltyOn && <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Turn on the loyalty program above for the card to show.</p>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Show the scratch card to members
        </label>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <div className="space-y-1">
            <Label htmlFor="sc-points" className="text-xs">Points per circle</Label>
            <Input id="sc-points" type="number" min="1" max="100000" step="1" value={points} onChange={(e) => setPoints(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sc-title" className="text-xs">Reward after 5 circles</Label>
            <Input id="sc-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Free burger and drink" />
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="sc-note" className="text-xs">Reward details (optional)</Label>
          <Input id="sc-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Any burger from the menu with a soft drink. Dine-in only." />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {Number.isInteger(n) && n > 0 ? `A full card gives ${(5 * n).toLocaleString("en-IN")} points` : "Enter the points per circle"}
            {title.trim() ? ` and "${title.trim()}".` : "."} Rewards already unlocked keep their old description.
          </p>
          <Button size="sm" disabled={pending} onClick={save}>
            Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
