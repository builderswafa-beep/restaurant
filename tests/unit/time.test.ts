import { describe, expect, it } from "vitest";
import { dateInTimeZone, localDayRange, startOfDayUtc } from "@/lib/time";

describe("time zone helpers", () => {
  it("computes the local date in a zone", () => {
    const at = new Date("2026-12-05T20:00:00Z");
    expect(dateInTimeZone("Asia/Kolkata", at)).toBe("2026-12-06");
    expect(dateInTimeZone("America/New_York", at)).toBe("2026-12-05");
  });

  it("finds local midnight in UTC", () => {
    expect(startOfDayUtc("Asia/Kolkata", "2026-12-06").toISOString()).toBe("2026-12-05T18:30:00.000Z");
    expect(startOfDayUtc("UTC", "2026-12-06").toISOString()).toBe("2026-12-06T00:00:00.000Z");
  });

  it("handles DST transitions (23h and 25h days)", () => {
    const spring = localDayRange("America/New_York", new Date("2026-03-08T12:00:00Z"));
    expect((spring.end.getTime() - spring.start.getTime()) / 3600_000).toBe(23);
    const fall = localDayRange("America/New_York", new Date("2026-11-01T12:00:00Z"));
    expect((fall.end.getTime() - fall.start.getTime()) / 3600_000).toBe(25);
  });
});
