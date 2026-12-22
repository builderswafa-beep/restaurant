import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_GEMINI_MODEL, runGeminiAssistant } from "./gemini";
import { DEFAULT_OPENROUTER_MODEL, runOpenRouterAssistant } from "./openrouter";
import { AssistantError, contextBlock, INSTRUCTIONS, MAX_TOOL_ROUNDS, type AssistantReply, type ChatTurn } from "./prompt";
import { ASSISTANT_TOOLS, runAssistantTool, toolInputSchema, type ToolContext } from "./tools";

export { AssistantError, type ChatTurn };

export const ANTHROPIC_MODEL = "claude-opus-5-5";

type Provider =
  | { kind: "gemini"; apiKey: string; model: string }
  | { kind: "openrouter"; apiKey: string; model: string } | { kind: "anthropic"; apiKey: string };

/**
 * Which AI provider the server is set up for: GEMINI_API_KEY first, then
 * OPENROUTER_API_KEY, then ANTHROPIC_API_KEY. Keys are read here only and never reach the browser.
 */
function provider(): Provider | null {
  const gemini = process.env.GEMINI_API_KEY?.trim();
  if (gemini) return { kind: "gemini", apiKey: gemini, model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL };
  const openrouter = process.env.OPENROUTER_API_KEY?.trim();
  if (openrouter) return { kind: "openrouter", apiKey: openrouter, model: process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL };
  const anthropic = process.env.ANTHROPIC_API_KEY?.trim();
  if (anthropic) return { kind: "anthropic", apiKey: anthropic };
  return null;
}

export function isAssistantConfigured(): boolean {
  return provider() !== null;
}

/**
 * Runs one assistant turn: the model may call the read-only tools several times
 * (each runs as the signed-in user) and then answers. Throws AssistantError
 * with a message for staff when the provider fails.
 */
export async function runAssistant(tc: ToolContext, roleNames: string[], history: ChatTurn[]): Promise<AssistantReply> {
  const p = provider();
  if (!p) throw new AssistantError("The AI assistant is not set up yet. Ask the owner to add an AI API key on the server.", 503);
  if (p.kind === "gemini") {
    return runGeminiAssistant({ apiKey: p.apiKey, model: p.model }, tc, `${INSTRUCTIONS}\n\n${contextBlock(tc, roleNames)}`, history);
  }
  if (p.kind === "openrouter") {
    return runOpenRouterAssistant(
      { apiKey: p.apiKey, model: p.model, appUrl: process.env.NEXT_PUBLIC_APP_URL },
      tc,
      `${INSTRUCTIONS}\n\n${contextBlock(tc, roleNames)}`,
      history,
    );
  }
  try {
    return await runAnthropic(p.apiKey, tc, roleNames, history);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AssistantError("The Anthropic API key was rejected. Ask the owner to check ANTHROPIC_API_KEY.", 503);
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AssistantError("The AI service is busy right now. Please try again in a minute.", 503);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("[assistant] Anthropic API error", err.status, err.message);
      throw new AssistantError("The AI service had a problem answering. Please try again.", 502);
    }
    throw err;
  }
}

async function runAnthropic(apiKey: string, tc: ToolContext, roleNames: string[], history: ChatTurn[]): Promise<AssistantReply> {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 90_000 });

  const tools: Anthropic.Beta.BetaTool[] = ASSISTANT_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: toolInputSchema(t),
  }));

  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.text }));
  const toolsUsed: string[] = [];

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const response = await client.beta.messages.create({
      model: ANTHROPIC_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: [
        { type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } },
        { type: "text", text: contextBlock(tc, roleNames) },
      ],
      tools,
      messages,
    });

    if (response.stop_reason === "refusal") {
      return { text: "I can't help with that request.", toolsUsed };
    }

    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();

    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }

    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || calls.length === 0) {
      if (response.stop_reason === "max_tokens") {
        return { text: `${text}\n\n(The answer was cut short. Try a narrower question.)`.trim(), toolsUsed };
      }
      return { text: text || "I couldn't put an answer together. Please rephrase the question.", toolsUsed };
    }

    if (round === MAX_TOOL_ROUNDS) break;

    messages.push({ role: "assistant", content: response.content });
    const results = await Promise.all(
      calls.map(async (call) => {
        toolsUsed.push(call.name);
        const outcome = await runAssistantTool(tc, call.name, call.input);
        return {
          type: "tool_result" as const,
          tool_use_id: call.id,
          content: outcome.content,
          is_error: !outcome.ok,
        };
      }),
    );
    messages.push({ role: "user", content: results });
  }

  return { text: "That question needed too many lookups. Please ask something more specific.", toolsUsed };
}
