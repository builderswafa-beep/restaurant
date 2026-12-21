import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyUrbanPiperEvent, describeIngestError, ingestErrorIsPermanent } from "@/features/delivery/webhook";

const sample = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../fixtures/urbanpiper-order-relay.json"), "utf8")) as unknown;

describe("classifyUrbanPiperEvent", () => {
  it("recognises the docs' order relay sample by header or by shape", () => {
    expect(classifyUrbanPiperEvent("18", sample)).toEqual({ kind: "order", externalOrderId: "3444567" });
    expect(classifyUrbanPiperEvent(null, sample)).toEqual({ kind: "order", externalOrderId: "3444567" });
  });
  it("recognises status updates", () => {
    const status = { order_id: 1005226, new_state: "customer_cancelled", prev_state: "Placed" };
    expect(classifyUrbanPiperEvent("60008", status)).toEqual({ kind: "status", externalOrderId: "1005226" });
    expect(classifyUrbanPiperEvent(null, status)).toEqual({ kind: "status", externalOrderId: "1005226" });
  });
  it("ignores other callbacks", () => {
    expect(classifyUrbanPiperEvent("60015", { action: "disable", platform: "zomato" }).kind).toBe("other");
    expect(classifyUrbanPiperEvent(null, "nope").kind).toBe("other");
  });
});

describe("ingest errors", () => {
  it("names unmapped items and treats them as permanent (422, not retried)", () => {
    const error = { message: "unmapped_items", details: JSON.stringify([{ ref: "13", title: "Margherita Pizza" }]) };
    expect(describeIngestError(error)).toBe("Items not linked to your menu: Margherita Pizza (id 13).");
    expect(ingestErrorIsPermanent(error)).toBe(true);
  });
  it("lets UrbanPiper retry unexpected failures", () => {
    expect(ingestErrorIsPermanent({ message: "deadlock detected" })).toBe(false);
    expect(describeIngestError({ message: "deadlock detected" })).toMatch(/retry/);
  });
});
