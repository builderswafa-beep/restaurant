import { describe, expect, it } from "vitest";
import { allocateMinor, applyBps, formatMoney, parseMoneyToMinor, splitInclusiveTax } from "@/lib/money";

describe("money", () => {
  it("parses decimal input into minor units without float drift", () => {
    expect(parseMoneyToMinor("249.5", "INR")).toBe(24950);
    expect(parseMoneyToMinor("0.29", "INR")).toBe(29);
    expect(parseMoneyToMinor("1,299.99", "INR")).toBe(129999);
    expect(parseMoneyToMinor("10", "JPY")).toBe(10);
    expect(parseMoneyToMinor("10.5", "JPY")).toBeNull();
    expect(parseMoneyToMinor("1.234", "INR")).toBeNull();
    expect(parseMoneyToMinor("-5", "INR")).toBeNull();
    expect(parseMoneyToMinor("abc", "INR")).toBeNull();
  });

  it("formats minor units for display", () => {
    expect(formatMoney(24950, "INR")).toBe("₹249.50");
    expect(formatMoney(1000, "USD", "en-US")).toBe("$10.00");
  });

  it("applies basis points with half-up rounding", () => {
    expect(applyBps(10000, 500)).toBe(500); // 5% of ₹100
    expect(applyBps(999, 250)).toBe(25); // 24.975 → 25
    expect(applyBps(10, 250)).toBe(0); // 0.25 → 0
    expect(() => applyBps(1.5, 100)).toThrow();
  });

  it("splits inclusive tax so net + tax equals gross", () => {
    for (const gross of [1, 99, 10500, 123457]) {
      const { netMinor, taxMinor } = splitInclusiveTax(gross, 500);
      expect(netMinor + taxMinor).toBe(gross);
    }
    expect(splitInclusiveTax(10500, 500)).toEqual({ netMinor: 10000, taxMinor: 500 });
  });

  it("allocates amounts exactly across weights", () => {
    expect(allocateMinor(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateMinor(1001, [2, 1]).reduce((a, b) => a + b, 0)).toBe(1001);
    expect(allocateMinor(50, [0, 0])).toEqual([0, 0]);
  });
});

describe("minorToInput", () => {
  it("round-trips with parseMoneyToMinor", async () => {
    const { minorToInput, parseMoneyToMinor } = await import("@/lib/money");
    expect(minorToInput(24950, "INR")).toBe("249.50");
    expect(minorToInput(5, "USD")).toBe("0.05");
    expect(minorToInput(1200, "JPY")).toBe("1200");
    expect(minorToInput(1234, "KWD")).toBe("1.234");
    for (const minor of [0, 1, 99, 100, 24950, 999999999]) {
      expect(parseMoneyToMinor(minorToInput(minor, "INR"), "INR")).toBe(minor);
    }
  });
});
