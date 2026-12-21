import { describe, expect, it } from "vitest";
import { DEFAULT_OPENROUTER_MODEL, OPENROUTER_URL, runOpenRouterAssistant } from "@/features/assistant/openrouter";
import { AssistantError, type ChatTurn } from "@/features/assistant/prompt";
import { BRANCH, ctx, type Db } from "./assistant-fake-db";

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

/** A fake fetch that replays scripted OpenRouter responses and records each request. */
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

const toolCall = (id: string, name: string, args: string) => ({
  choices: [{ finish_reason: "tool_calls", message: { content: null, tool_calls: [{ id, type: "function", function: { name, arguments: args } }] } }],
});
const answer = (text: string, finish = "stop") => ({ choices: [{ finish_reason: finish, message: { content: text } }] });

const db: Db = {
  orders: [
    { id: "o1", branch_id: BRANCH, status: "completed", source: "swiggy", order_type: "takeaway", total_minor: 40000, business_date: "2026-12-21" },
  ],
};
const ask: ChatTurn[] = [{ role: "user", text: "How much revenue today?" }];

async function run(responses: { status?: number; body: unknown }[], history: ChatTurn[] = ask, model = DEFAULT_OPENROUTER_MODEL) {
  const s = scripted(responses);
  const result = runOpenRouterAssistant({ apiKey: "test-key", model, fetchImpl: s.fetchImpl, appUrl: "https://example.test" }, ctx(db), "SYSTEM", history);
  return { result, sent: s.sent };
}

describe("OpenRouter assistant", () => {
  it("defaults to a free OpenRouter model", () => {
    expect(DEFAULT_OPENROUTER_MODEL).toBe("z-ai/glm-5.3:free");
  });

  it("runs the read-only tools and returns the model's answer", async () => {
    const { result, sent } = await run([
      { body: toolCall("c1", "get_sales_summary", '{"start_date":"2026-12-21"}') },
      { body: answer("Order sales today: **₹400.00** (all Swiggy).") },
    ]);
    await expect(result).resolves.toEqual({ text: "Order sales today: **₹400.00** (all Swiggy).", toolsUsed: ["get_sales_summary"] });

    expect(sent[0].url).toBe(OPENROUTER_URL);
    expect(sent[0].headers.Authorization).toBe("Bearer test-key");
    expect(sent[0].body).toMatchObject({ model: "z-ai/glm-5.3:free", tool_choice: "auto", provider: { require_parameters: true } });
    const tools = sent[0].body.tools as { type: string; function: { name: string; parameters: { type: string } } }[];
    expect(tools.map((t) => t.function.name)).toContain("get_inventory");
    expect(tools.every((t) => t.type === "function" && t.function.parameters.type === "object")).toBe(true);

    // Second request replays the assistant tool call and the tool result.
    const msgs = sent[1].body.messages as { role: string; tool_call_id?: string; content: string | null }[];
    expect(msgs[0]).toEqual({ role: "system", content: "SYSTEM" });
    expect(msgs.at(-2)).toMatchObject({ role: "assistant" });
    const toolMsg = msgs.at(-1)!;
    expect(toolMsg).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(JSON.parse(toolMsg.content!).order_sales.total).toBe("₹400.00");
  });

  it("turns HTTP errors into clear panel messages", async () => {
    const cases: [number, RegExp][] = [
      [401, /API key was rejected/],
      [402, /out of credits/],
      [429, /rate-limited/],
      [503, /tool calling/],
      [404, /removed.*OPENROUTER_MODEL/],
      [400, /removed.*OPENROUTER_MODEL/],
      [502, /unavailable/],
    ];
    for (const [status, msg] of cases) {
      const { result } = await run([{ status, body: { error: { code: status, message: "x" } } }], ask, "some/model:free");
      await expect(result).rejects.toThrow(msg);
    }
  });

  it("treats an error inside an HTTP 200 body as a failure", async () => {
    const { result } = await run([{ body: { error: { code: 429, message: "Rate limit exceeded: free-models-per-day" } } }]);
    await expect(result).rejects.toBeInstanceOf(AssistantError);
    const mid = await run([{ body: { choices: [{ finish_reason: "error", error: { code: 502, message: "upstream" }, message: { content: "" } }] } }]);
    await expect(mid.result).rejects.toThrow(/unavailable/);
  });

  it("refuses to show numbers the model did not look up", async () => {
    const { result } = await run([{ body: answer("Revenue today is ₹12,345.") }]);
    await expect(result).rejects.toThrow(/without looking up your data/);
  });

  it("allows a plain answer with no figures, and follow-ups about earlier answers", async () => {
    await expect((await run([{ body: answer("I can only read data, not change prices.") }])).result).resolves.toMatchObject({
      text: "I can only read data, not change prices.",
    });
    const history = [...ask, { role: "assistant" as const, text: "Order sales today: ₹400.00." }, { role: "user" as const, text: "Say that again" }];
    await expect((await run([{ body: answer("Order sales today: ₹400.00.") }], history)).result).resolves.toMatchObject({
      text: "Order sales today: ₹400.00.",
    });
  });

  it("gives up with a clear message when the model keeps calling tools wrongly", async () => {
    const { result, sent } = await run([
      { body: toolCall("a", "get_sales_summary", "{not json") },
      { body: toolCall("b", "make_coffee", "{}") },
      { body: toolCall("c", "get_sales_summary", '{"start_date":"today"}') },
      { body: toolCall("d", "get_sales_summary", '{"start_date":"yesterday"}') },
    ]);
    await expect(result).rejects.toThrow(/not calling the data tools correctly/);
    expect(sent).toHaveLength(4);
    const msgs = sent[1].body.messages as { role: string; content: string }[];
    expect(msgs.at(-1)!.content).toMatch(/not valid JSON/);
  });

  it("does not count permission errors as model mistakes", async () => {
    const s = scripted([
      { body: toolCall("a", "get_inventory", "{}") },
      { body: answer("Your role cannot see inventory.") },
    ]);
    const out = await runOpenRouterAssistant({ apiKey: "k", model: "m", fetchImpl: s.fetchImpl }, ctx(db, ["orders.view"]), "S", ask);
    expect(out.text).toBe("Your role cannot see inventory.");
    const msgs = s.sent[1].body.messages as { role: string; content: string }[];
    expect(msgs.at(-1)!.content).toMatch(/^Error: .*inventory\.view/);
  });
});
