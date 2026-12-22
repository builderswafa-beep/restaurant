import type { NextRequest } from "next/server";
import { z } from "zod";
import { AssistantError, isAssistantConfigured, runAssistant } from "@/features/assistant/agent";
import type { ToolContext } from "@/features/assistant/tools";
import { getActiveBranch } from "@/features/dashboard/branch";
import { allow, json, rejectCrossSite } from "@/features/guest/guest-api";
import { getCurrentUser, getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { dateInTimeZone } from "@/lib/time";

// A turn can take several model calls plus database reads.
export const maxDuration = 120;

const bodySchema = z.object({
  slug: z.string().min(1).max(80),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40)
    .refine((m) => m[0].role === "user" && m[m.length - 1].role === "user", "The conversation must start and end with a question."),
});

export async function POST(request: NextRequest) {
  const rejected = rejectCrossSite(request);
  if (rejected) return rejected;

  const user = await getCurrentUser();
  if (!user) return json({ error: "Please sign in again." }, 401);

  let body: z.infer<typeof bodySchema>;
  try {
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: "That message could not be sent." }, 400);
    body = parsed.data;
  } catch {
    return json({ error: "That message could not be sent." }, 400);
  }

  if (!isAssistantConfigured()) {
    return json({ error: "The AI assistant is not set up yet. Ask the owner to add a Gemini, OpenRouter or Anthropic API key on the server." }, 503);
  }

  // RLS-scoped: a user who is not staff of this restaurant gets a 404 here.
  const ctx = await getStaffContext(body.slug);
  const branch = await getActiveBranch(ctx);
  if (!branch) return json({ error: "No branch is available to this account." }, 403);

  if (!(await allow(`assistant:${user.id}`, 30, 600))) {
    return json({ error: "Too many questions in a short time. Please wait a few minutes." }, 429);
  }

  const timeZone = branch.timezone ?? ctx.restaurant.timezone;
  const now = new Date();
  const tc: ToolContext = {
    supabase: await getSupabaseServerClient(),
    can: ctx.can,
    restaurant: { id: ctx.restaurant.id, name: ctx.restaurant.name, currency: ctx.restaurant.currency },
    branch: { id: branch.id, name: branch.name, timeZone },
    today: dateInTimeZone(timeZone, now),
    now,
  };

  try {
    const reply = await runAssistant(tc, ctx.roleNames, body.messages.slice(-20));
    return json({ reply: reply.text, toolsUsed: [...new Set(reply.toolsUsed)] });
  } catch (err) {
    if (err instanceof AssistantError) {
      console.warn("[assistant]", err.status, err.message);
      return json({ error: err.message }, err.status);
    }
    console.error("[assistant] failed", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
