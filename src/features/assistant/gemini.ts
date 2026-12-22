import { ASSISTANT_TOOLS, runAssistantTool, toolInputSchema, type ToolContext } from "./tools";
import { AssistantError, MAX_TOOL_ROUNDS, type AssistantReply, type ChatTurn } from "./prompt";

/**
 * Google Gemini API, generateContent with function calling
 * (https://aistudio.google.com/api-reference/generate-content/generate-content).
 * Called over REST with the documented field names: contents, systemInstruction,
 * tools[].functionDeclarations[].parametersJsonSchema and toolConfig.functionCallingConfig.
 */
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/**
 * Stable model with function calling and a free tier ("Free of charge" input and
 * output on its model page, https://aistudio.google.com/docs/models/gemini-3.8-flash),
 * checked 2026-12-21. Override with GEMINI_MODEL.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
/** After this many malformed or unknown tool calls in one turn, the model is judged unable to use the tools. */
const MAX_BAD_CALLS = 4;

type Part = {
  text?: string;
  thought?: boolean;
  functionCall?: { name?: string; args?: unknown; id?: string };
  functionResponse?: { name: string; id?: string; response: Record<string, unknown> };
  [key: string]: unknown;
};
type Content = { role: "user" | "model"; parts: Part[] };
type ApiError = { code?: number | string; message?: string; status?: string };
type GenerateResponse = {
  error?: ApiError;
  promptFeedback?: { blockReason?: string };
  candidates?: { content?: { role?: string; parts?: Part[] }; finishReason?: string }[];
};

export type GeminiConfig = {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
};

const BLOCKED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "LANGUAGE", "OTHER"]);
const BAD_TOOL_CALL = new Set(["MALFORMED_FUNCTION_CALL", "UNEXPECTED_TOOL_CALL", "TOO_MANY_TOOL_CALLS"]);

/** Maps a Gemini API error to a message for staff. Never includes the key. */
export function describeGeminiError(status: number, model: string, err?: ApiError): AssistantError {
  const text = `${err?.status ?? ""} ${err?.message ?? ""}`;
  if (status === 401 || /API[_ ]key|UNAUTHENTICATED/i.test(text)) {
    return new AssistantError("The Gemini API key was rejected. Ask the owner to check GEMINI_API_KEY.", 503);
  }
  switch (status) {
    case 403:
      return new AssistantError("Google refused this request (the key may lack access to this model or the API is not enabled). Ask the owner to check the Gemini key.", 503);
    case 404:
      return new AssistantError(
        `Google did not find the model "${model}". It may have been renamed or retired. Ask the owner to set GEMINI_MODEL to a current model with function calling.`,
        502,
      );
    case 408:
    case 504:
      return new AssistantError("The AI model took too long to answer. Please try again.", 504);
    case 429:
      return new AssistantError(
        `The Gemini quota for ${model} is used up for now. The free tier allows only a limited number of requests per minute and per day, and each question can use several. Wait a little and try again, or ask the owner to enable billing on the Gemini key.`,
        503,
      );
    case 500:
    case 503:
      return new AssistantError("Google's AI service is overloaded or had a problem. Please try again in a minute.", 503);
    case 400:
      return new AssistantError(
        `Google rejected the request for model "${model}". The model may not support function calling, which the assistant needs to read your data. Ask the owner to set GEMINI_MODEL to a model that does.`,
        502,
      );
    default:
      return new AssistantError("The AI model is unavailable or gave an invalid response. Please try again.", 502);
  }
}

function looksLikeData(text: string): boolean {
  return /\d/.test(text);
}

/**
 * Runs one assistant turn through Gemini. The model calls the same read-only,
 * permission-checked tools as the other providers. Quota errors, a missing model,
 * broken tool calls and answers given without any lookup become an
 * AssistantError, never an answer.
 */
export async function runGeminiAssistant(
  config: GeminiConfig,
  tc: ToolContext,
  system: string,
  history: ChatTurn[],
): Promise<AssistantReply> {
  const doFetch = config.fetchImpl ?? fetch;
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(config.model)}:generateContent`;
  const tools = [
    {
      functionDeclarations: ASSISTANT_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        parametersJsonSchema: toolInputSchema(t),
      })),
    },
  ];
  const contents: Content[] = history.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] }));
  const toolsUsed: string[] = [];
  let goodCalls = 0;
  let badCalls = 0;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          tools,
          toolConfig: { functionCallingConfig: { mode: "AUTO" } },
          generationConfig: { maxOutputTokens: 8000 },
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw describeGeminiError(408, config.model);
      throw new AssistantError("Could not reach Google's AI service. Please try again.", 502);
    }

    const body = (await res.json().catch(() => null)) as GenerateResponse | null;
    if (!res.ok) throw describeGeminiError(res.status, config.model, body?.error);
    if (!body) throw describeGeminiError(502, config.model);
    if (body.error) throw describeGeminiError(Number(body.error.code) || 502, config.model, body.error);
    if (body.promptFeedback?.blockReason) return { text: "I can't help with that request.", toolsUsed };

    const candidate = body.candidates?.[0];
    if (!candidate) throw describeGeminiError(502, config.model);
    const finish = candidate.finishReason ?? "";
    const parts = candidate.content?.parts ?? [];
    const calls = parts.filter((p) => p.functionCall);
    const text = parts
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text)
      .join("")
      .trim();

    if (BAD_TOOL_CALL.has(finish) && calls.length === 0) {
      badCalls += 1;
      if (badCalls >= MAX_BAD_CALLS || round === MAX_TOOL_ROUNDS) break;
      contents.push({
        role: "user",
        parts: [{ text: "Your last tool call was malformed. Call one of the provided tools with arguments that match its parameters." }],
      });
      continue;
    }

    if (calls.length === 0) {
      if (BLOCKED.has(finish)) return { text: "I can't help with that request.", toolsUsed };
      if (!text) throw new AssistantError(`The AI model (${config.model}) returned an empty answer. Please try again.`, 502);
      const answeredBefore = history.some((t) => t.role === "assistant");
      if (goodCalls === 0 && !answeredBefore && looksLikeData(text)) {
        throw new AssistantError(
          `The AI model (${config.model}) answered without looking up your data, so its answer was not shown. Please try again.`,
          502,
        );
      }
      if (finish === "MAX_TOKENS") return { text: `${text}\n\n(The answer was cut short. Try a narrower question.)`, toolsUsed };
      return { text, toolsUsed };
    }

    if (round === MAX_TOOL_ROUNDS) {
      return { text: "That question needed too many lookups. Please ask something more specific.", toolsUsed };
    }

    // The model's turn goes back unchanged, so any thoughtSignature parts are kept.
    contents.push({ role: "model", parts });
    const responses = await Promise.all(
      calls.map(async ({ functionCall }): Promise<Part> => {
        const name = functionCall?.name ?? "";
        const args = functionCall?.args ?? {};
        toolsUsed.push(name);
        const outcome = await runAssistantTool(tc, name, args);
        if (outcome.ok) goodCalls += 1;
        else if (outcome.invalidCall) badCalls += 1;
        return {
          functionResponse: {
            name,
            ...(functionCall?.id ? { id: functionCall.id } : {}),
            response: outcome.ok ? { result: outcome.content } : { error: outcome.content },
          },
        };
      }),
    );
    contents.push({ role: "user", parts: responses });

    if (badCalls >= MAX_BAD_CALLS) break;
  }

  throw new AssistantError(
    `The AI model (${config.model}) is not calling the data tools correctly, so no answer was shown. Please try again, or ask the owner to set GEMINI_MODEL to another model.`,
    502,
  );
}
