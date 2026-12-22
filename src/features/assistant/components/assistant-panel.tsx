"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, RotateCcw, SendHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Turn = { role: "user" | "assistant"; text: string; error?: boolean };

const SUGGESTIONS = [
  "How much revenue today?",
  "What's low in inventory?",
  "How many orders are pending right now?",
  "Top-selling items this week",
  "Swiggy vs Zomato sales this month",
  "Reservations for tomorrow",
];

/** Inline **bold** only; everything else is plain text (React escapes it). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

/** Minimal, safe rendering of the assistant's short answers: paragraphs and "-" lists. */
function Answer({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      blocks.push(
        <ul key={`l${blocks.length}`} className="list-disc space-y-0.5 pl-5">
          {list.map((li, i) => (
            <li key={i}>{inline(li)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(bullet[1]);
      continue;
    }
    flush();
    if (line.trim()) blocks.push(<p key={`p${blocks.length}`}>{inline(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <div className="space-y-2">{blocks}</div>;
}

export function AssistantPanel({ slug, enabled }: { slug: string; enabled: boolean }) {
  const storageKey = `dineos_assistant_${slug}`;
  const [open, setOpen] = useState(false);
  // The conversation lives in this browser tab only (no answers are stored on the
  // server). The sheet is closed on first render, so this never affects hydration.
  const [turns, setTurns] = useState<Turn[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as Turn[];
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(turns.slice(-40)));
    } catch {
      /* storage full or blocked */
    }
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, storageKey]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || pending || !enabled) return;
    const next: Turn[] = [...turns, { role: "user", text }];
    setTurns(next);
    setDraft("");
    setPending(true);
    try {
      // Failed turns are shown but not sent back as conversation history.
      const history: { role: "user" | "assistant"; text: string }[] = [];
      for (const t of next) {
        if (t.error) continue;
        const last = history[history.length - 1];
        if (last && last.role === t.role) last.text = t.text;
        else history.push({ role: t.role, text: t.text });
      }
      while (history.length && history[0].role !== "user") history.shift();
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, messages: history.slice(-20) }),
      });
      const data = (await res.json().catch(() => null)) as { reply?: string; error?: string } | null;
      if (!res.ok || !data?.reply) {
        setTurns((t) => [...t, { role: "assistant", text: data?.error ?? "Something went wrong. Please try again.", error: true }]);
      } else {
        setTurns((t) => [...t, { role: "assistant", text: data.reply! }]);
      }
    } catch {
      setTurns((t) => [...t, { role: "assistant", text: "Could not reach the server. Check the connection and try again.", error: true }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        onClick={() => setOpen(true)}
        className="shadow-elev-3 fixed right-4 bottom-24 z-40 h-11 gap-2 rounded-full px-4 md:right-6 md:bottom-6 print:hidden"
        aria-label="Ask the AI assistant"
      >
        <Sparkles className="size-4" aria-hidden="true" />
        Ask AI
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="border-border/60 border-b pr-12">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="text-primary size-4" aria-hidden="true" />
              AI assistant
            </SheetTitle>
            <SheetDescription>Answers come from your live restaurant data, limited to what your role can see.</SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {!enabled && (
              <p className="bg-muted text-muted-foreground rounded-xl p-3">
                The AI assistant is not set up yet. The owner needs to add a Gemini key (GEMINI_API_KEY), an OpenRouter key (OPENROUTER_API_KEY) or an Anthropic key (ANTHROPIC_API_KEY) to the server settings.
              </p>
            )}
            {enabled && turns.length === 0 && (
              <div className="space-y-3">
                <p className="text-muted-foreground">Ask about sales, orders, menu, stock, reservations, customers or feedback. Try:</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => ask(s)}
                      className="border-border hover:bg-muted rounded-full border px-3 py-1.5 text-left text-xs transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={cn("flex", t.role === "user" ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed",
                    t.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : t.error
                        ? "bg-destructive/10 text-destructive rounded-bl-md"
                        : "bg-muted rounded-bl-md",
                  )}
                >
                  {t.role === "assistant" && !t.error ? <Answer text={t.text} /> : <p className="whitespace-pre-wrap">{t.text}</p>}
                </div>
              </div>
            ))}
            {pending && (
              <div className="text-muted-foreground flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Checking your data…
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="border-border/60 flex items-end gap-2 border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft);
            }}
          >
            {turns.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setTurns([])}
                disabled={pending}
                aria-label="Start a new conversation"
                title="New conversation"
              >
                <RotateCcw className="size-4" />
              </Button>
            )}
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(draft);
                }
              }}
              placeholder={enabled ? "Ask about today's sales, stock, orders…" : "Assistant not set up"}
              rows={1}
              maxLength={4000}
              disabled={!enabled}
              className="max-h-32 min-h-10 resize-none"
              aria-label="Your question"
            />
            <Button type="submit" size="icon" disabled={!enabled || pending || !draft.trim()} aria-label="Send">
              <SendHorizontal className="size-4" />
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
