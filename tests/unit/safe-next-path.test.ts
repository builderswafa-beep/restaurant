import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/actions";

describe("safeNextPath", () => {
  it("keeps pages of our own site", () => {
    for (const path of ["/", "/dashboard", "/station/spoon/pos?tab=open&next=%2Fme", "/account/password#form", "/r/spoon/account?from=https://x.example"]) {
      expect(safeNextPath(path)).toBe(path);
    }
  });

  it("never lets a link leave the site", () => {
    const bad = [
      "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r\n/evil.example", "/\t\\evil.example",
      "/.//evil.example", "/x/..//evil.example", "/%2e//evil.example", "https://evil.example", "javascript:alert(1)", "evil.example", " //evil.example", "", null, undefined, 5,
    ];
    for (const next of bad) expect(safeNextPath(next), JSON.stringify(next)).toBe("/dashboard");
    expect(safeNextPath("//evil.example", "/me")).toBe("/me");
  });
});
