import { describe, expect, it } from "vitest";
import { twoStepCodeSchema, twoStepPath, verifiedDevices } from "@/features/auth/two-step";

describe("two-step login", () => {
  it("accepts a 6-digit code, with or without the space apps show", () => {
    expect(twoStepCodeSchema.parse("123 456")).toBe("123456");
    for (const bad of ["", "12345", "1234567", "12a456"]) expect(twoStepCodeSchema.safeParse(bad).success).toBe(false);
  });

  it("only counts authenticator devices that finished setup, oldest first", () => {
    const f = (id: string, factor_type: string, status: string, created_at: string) => ({ id, factor_type, status, created_at, friendly_name: id });
    const devices = verifiedDevices([f("b", "totp", "verified", "2026-02-01"), f("x", "totp", "unverified", "2026-01-01"), f("p", "phone", "verified", "2026-01-01"), f("a", "totp", "verified", "2026-01-01")]);
    expect(devices.map((d) => d.id)).toEqual(["a", "b"]);
    expect(verifiedDevices(undefined)).toEqual([]);
  });

  it("keeps the page to return to", () => {
    expect(twoStepPath("/dashboard/spoon?tab=a&b=1")).toBe("/two-step?next=%2Fdashboard%2Fspoon%3Ftab%3Da%26b%3D1");
    expect(twoStepPath()).toBe("/two-step");
  });
});
