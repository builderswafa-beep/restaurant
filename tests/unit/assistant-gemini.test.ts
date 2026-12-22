import { describe, expect, it } from "vitest";
import { DEFAULT_GEMINI_MODEL, GEMINI_API_BASE, runGeminiAssistant } from "@/features/assistant/gemini";
import { AssistantError, type ChatTurn } from "@/features/assistant/prompt";
import { BRANCH, ctx, type Db } from "./assistant-fake-db";

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

/** A fake fetch that replays scripted Gemini responses and records each request. */
function scripted(responses: { status?: number; body: unknown }[]) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra request");
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, sent };
}

const callParts = (calls: { name: string; args: unknown; id?: string }[], extra: object[] = []) => ({
  candidates: [{ finishReason: "STOP", content: { role: "model", parts: [...extra, ...calls.map((c) => ({ functionCall: c }))] } }],
});
const answer = (text: string, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { role: "model", parts: [{ text }] } }] });

const db: Db = {
  orders: [
    { id: "o1", branch_id: BRANCH, status: "completed", source: "dine_in", order_type: "dine_in", total_minor: 10000, business_date: "2026-12-21" },
  ],
};
const ask: ChatTurn[] = [{ role: "user", text: "How much revenue today?" }];

async function run(responses: { status?: number; body: unknown }[], history: ChatTurn[] = ask, model = DEFAULT_GEMINI_MODEL) {
  const s = scripted(responses);
  const result = runGeminiAssistant({ apiKey: "test-key", model, fetchImpl: s.fetchImpl }, ctx(db), "SYSTEM", history);
  return { result, sent: s.sent };
}

describe("Gemini assistant", () => {
  it("defaults to a free-tier Gemini model with function calling", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.8-flash");
  });

  it("runs the read-only tools and returns the model's answer", async () => {
    const signed = { text: "", thought: true, thoughtSignature: "sig-123" };
    const { result, sent } = await run([
      { body: callParts([{ name: "get_sales_summary", args: { start_date: "2026-12-21" }, id: "call-1" }], [signed]) },
      { body: answer("Order sales today: **₹100.00**.") },
    ]);
    await expect(result).resolves.toEqual({ text: "Order sales today: **₹100.00**.", toolsUsed: ["get_sales_summary"] });

    expect(sent[0].url).toBe(`${GEMINI_API_BASE}/gemini-3.8-flash:generateContent`);
    expect(sent[0].url).not.toContain("test-key");
    expect(sent[0].headers["x-goog-api-key"]).toBe("test-key");
    expect(sent[0].body).toMatchObject({
      systemInstruction: { parts: [{ text: "SYSTEM" }] },
      contents: [{ role: "user", parts: [{ text: "How much revenue today?" }] }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
    });
    const decls = (sent[0].body.tools as { functionDeclarations: { name: string; parametersJsonSchema: { type: string; $schema?: string } }[] }[])[0]
      .functionDeclarations;
    expect(decls.map((d) => d.name)).toContain("get_inventory");
    expect(decls.every((d) => d.parametersJsonSchema.type === "object" && d.parametersJsonSchema.$schema === undefined)).toBe(true);

    // The model turn goes back unchanged (thought signature kept), then the function response.
    const contents = sent[1].body.contents as { role: string; parts: Record<string, unknown>[] }[];
    expect(contents.at(-2)).toEqual({ role: "model", parts: [signed, { functionCall: { name: "get_sales_summary", args: { start_date: "2026-12-21" }, id: "call-1" } }] });
    const last = contents.at(-1)!;
    expect(last.role).toBe("user");
    const fr = last.parts[0].functionResponse as { name: string; id: string; response: { result: string } };
    expect(fr.name).toBe("get_sales_summary");
    expect(fr.id).toBe("call-1");
    expect(fr.response.result).toContain("₹100.00");
  });

  it("maps the earlier assistant turns to the model role", async () => {
    const history: ChatTurn[] = [...ask, { role: "assistant", text: "₹100.00" }, { role: "user", text: "And yesterday?" }];
    const { result, sent } = await run([{ body: answer("Same as before: ₹100.00.") }], history);
    await expect(result).resolves.toMatchObject({ text: "Same as before: ₹100.00." });
    expect((sent[0].body.contents as { role: string }[]).map((c) => c.role)).toEqual(["user", "model", "user"]);
  });

  it.each([
    [429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }, /quota .* used up/i],
    [400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } }, /GEMINI_API_KEY/],
    [401, { error: { code: 401, message: "unauthenticated" } }, /GEMINI_API_KEY/],
    [403, { error: { code: 403, status: "PERMISSION_DENIED", message: "denied" } }, /refused/],
    [404, { error: { code: 404, status: "NOT_FOUND", message: "models/x is not found" } }, /GEMINI_MODEL/],
    [400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "Function calling is not enabled" } }, /function calling/],
    [503, { error: { code: 503, status: "UNAVAILABLE", message: "overloaded" } }, /overloaded/],
  ])("turns HTTP %i into a clear message", async (status, body, message) => {
    const { result } = await run([{ status, body }]);
    await expect(result).rejects.toThrow(message);
    await expect(result).rejects.toBeInstanceOf(AssistantError);
  });

  it("never shows numbers the model gave without a lookup", async () => {
    const { result } = await run([{ body: answer("Revenue today is ₹5,000.") }]);
    await expect(result).rejects.toThrow(/without looking up your data/);
  });

  it("answers without a lookup when no numbers are involved", async () => {
    const { result } = await run([{ body: answer("Hello! Ask me about sales, orders or stock.") }]);
    await expect(result).resolves.toMatchObject({ text: "Hello! Ask me about sales, orders or stock." });
  });

  it("retries after a malformed function call and gives up after repeated ones", async () => {
    const bad = { candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL", content: { parts: [] } }] };
    const recovered = await run([{ body: bad }, { body: callParts([{ name: "get_sales_summary", args: {} }]) }, { body: answer("₹100.00 today.") }]);
    await expect(recovered.result).resolves.toMatchObject({ text: "₹100.00 today." });

    const broken = await run([{ body: bad }, { body: bad }, { body: bad }, { body: bad }]);
    await expect(broken.result).rejects.toThrow(/not calling the data tools correctly/);
  });

  it("counts unknown tools as bad calls", async () => {
    const unknown = callParts([{ name: "drop_tables", args: {} }]);
    const { result } = await run([{ body: unknown }, { body: unknown }, { body: unknown }, { body: unknown }]);
    await expect(result).rejects.toThrow(/not calling the data tools correctly/);
  });

  it("declines blocked prompts and answers", async () => {
    const blocked = await run([{ body: { promptFeedback: { blockReason: "SAFETY" } } }]);
    await expect(blocked.result).resolves.toMatchObject({ text: "I can't help with that request." });
    const safety = await run([{ body: { candidates: [{ finishReason: "SAFETY" }] } }]);
    await expect(safety.result).resolves.toMatchObject({ text: "I can't help with that request." });
  });
});
