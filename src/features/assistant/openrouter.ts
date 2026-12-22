import { ASSISTANT_TOOLS, runAssistantTool, toolInputSchema, type ToolContext } from "./tools";
import { AssistantError, MAX_TOOL_ROUNDS, type AssistantReply, type ChatTurn } from "./prompt";

/**
 * OpenRouter's Chat Completions API (https://openrouter.ai/docs/api/reference/overview)
 * with function tool calling (https://openrouter.ai/docs/features/tool-calling).
 * There is no official SDK for it, so these are the documented wire shapes.
 */
export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/**
 * Free model with tool support, picked from https://openrouter.ai/api/v1/models
 * (prompt and completion price 0, "tools" in supported_parameters) on 2026-12-21.
 * Free models are rate-limited and can be withdrawn: set OPENROUTER_MODEL to switch,
 * e.g. to a paid Claude model such as anthropic/claude-opus-5.5.
 */
export const DEFAULT_OPENROUTER_MODEL = "z-ai/glm-5.3:free";
/** After this many malformed or unknown tool calls in one turn, the model is judged unable to use the tools. */
const MAX_BAD_CALLS = 4;

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
type ApiError = { code?: number | string; message?: string };
type Completion = {
  error?: ApiError;
  choices?: { finish_reason?: string | null; error?: ApiError; message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
};

export type OpenRouterConfig = {
  apiKey: string;
  model: string;
  appUrl?: string;
  fetchImpl?: typeof fetch;
};

/** Maps an OpenRouter error (https://openrouter.ai/docs/api/reference/errors-and-debugging) to a message for staff. */
export function describeOpenRouterError(status: number, model: string): AssistantError {
  switch (status) {
    case 401:
      return new AssistantError("The OpenRouter API key was rejected. Ask the owner to check OPENROUTER_API_KEY.", 503);
    case 402:
      return new AssistantError("The OpenRouter account has run out of credits. Ask the owner to add credits or switch to another model.", 503);
    case 403:
      return new AssistantError("OpenRouter refused this request (moderation or key permissions). Try rephrasing the question.", 502);
    case 408:
    case 504:
      return new AssistantError("The AI model took too long to answer. Please try again.", 504);
    case 429:
      return new AssistantError(
        `The AI model (${model}) is rate-limited right now. Free OpenRouter models allow only a few requests a minute and a limited number a day, and each question can use several. Wait a little, or ask the owner to choose a paid model.`,
        503,
      );
    case 503:
      return new AssistantError(
        `No OpenRouter provider can run ${model} with tool calling, which the assistant needs to read your data. Ask the owner to choose a model that supports tools.`,
        503,
      );
    case 400:
    case 404:
      return new AssistantError(
        `OpenRouter did not accept the model "${model}". It may have been removed (free models come and go) or may not support tool calling. Ask the owner to set OPENROUTER_MODEL to a current model.`,
        502,
      );
    default:
      return new AssistantError("The AI model is unavailable or gave an invalid response. Please try again.", 502);
  }
}

function errorStatus(err: ApiError | undefined): number {
  const n = Number(err?.code);
  return Number.isInteger(n) && n >= 400 ? n : 502;
}

function looksLikeData(text: string): boolean {
  return /\d/.test(text);
}

/**
 * Runs one assistant turn through OpenRouter. The model calls the same
 * read-only, permission-checked tools as the Anthropic path. Failures a weak or
 * free model is prone to (rate limits, no tool support, broken tool calls,
 * answering without looking anything up) become an AssistantError, never an answer.
 */
export async function runOpenRouterAssistant(
  config: OpenRouterConfig,
  tc: ToolContext,
  system: string,
  history: ChatTurn[],
): Promise<AssistantReply> {
  const doFetch = config.fetchImpl ?? fetch;
  const tools = ASSISTANT_TOOLS.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: toolInputSchema(t) },
  }));
  const messages: Message[] = [{ role: "system", content: system }, ...history.map((t) => ({ role: t.role, content: t.text }))];
  const toolsUsed: string[] = [];
  let goodCalls = 0;
  let badCalls = 0;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    let res: Response;
    try {
      res = await doFetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "X-OpenRouter-Title": "Dinezoq",
          "X-OpenRouter-App-Visibility": "hidden",
          ...(config.appUrl ? { "HTTP-Referer": config.appUrl } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          tools,
          tool_choice: "auto",
          max_tokens: 8000,
          // Only route to providers that support every parameter sent, tools included.
          provider: { require_parameters: true },
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw describeOpenRouterError(408, config.model);
      throw new AssistantError("Could not reach OpenRouter. Please try again.", 502);
    }

    const body = (await res.json().catch(() => null)) as Completion | null;
    if (!res.ok) throw describeOpenRouterError(res.status, config.model);
    // Errors can also arrive with HTTP 200, at the top level or on the choice.
    if (!body) throw describeOpenRouterError(502, config.model);
    if (body.error) throw describeOpenRouterError(errorStatus(body.error), config.model);
    const choice = body.choices?.[0];
    if (!choice || choice.error || choice.finish_reason === "error") throw describeOpenRouterError(errorStatus(choice?.error), config.model);

    const text = (choice.message?.content ?? "").trim();
    const calls = choice.message?.tool_calls ?? [];

    if (calls.length === 0) {
      if (choice.finish_reason === "content_filter") return { text: "I can't help with that request.", toolsUsed };
      if (!text) throw new AssistantError(`The AI model (${config.model}) returned an empty answer. Please try again or choose another model.`, 502);
      const answeredBefore = history.some((t) => t.role === "assistant");
      if (goodCalls === 0 && !answeredBefore && looksLikeData(text)) {
        throw new AssistantError(
          `The AI model (${config.model}) answered without looking up your data, so its answer was not shown. Try again, or ask the owner to choose a model with reliable tool calling.`,
          502,
        );
      }
      if (choice.finish_reason === "length") return { text: `${text}\n\n(The answer was cut short. Try a narrower question.)`, toolsUsed };
      return { text, toolsUsed };
    }

    if (round === MAX_TOOL_ROUNDS) break;

    messages.push({ role: "assistant", content: choice.message?.content ?? null, tool_calls: calls });
    const results = await Promise.all(
      calls.map(async (call): Promise<Message> => {
        let input: unknown;
        try {
          input = call.function?.arguments?.trim() ? JSON.parse(call.function.arguments) : {};
        } catch {
          badCalls += 1;
          return { role: "tool", tool_call_id: call.id, content: "Error: the arguments were not valid JSON. Send a JSON object that matches the tool's parameters." };
        }
        const name = call.function?.name ?? "";
        toolsUsed.push(name);
        const outcome = await runAssistantTool(tc, name, input);
        if (outcome.ok) goodCalls += 1;
        else if (outcome.invalidCall) badCalls += 1;
        return { role: "tool", tool_call_id: call.id, content: outcome.ok ? outcome.content : `Error: ${outcome.content}` };
      }),
    );
    messages.push(...results);

    if (badCalls >= MAX_BAD_CALLS) {
      throw new AssistantError(
        `The AI model (${config.model}) is not calling the data tools correctly, so no answer was shown. Ask the owner to choose a model with reliable tool calling.`,
        502,
      );
    }
  }

  return { text: "That question needed too many lookups. Please ask something more specific.", toolsUsed };
}
