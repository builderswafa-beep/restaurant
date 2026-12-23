import { describe, expect, it } from "vitest";
import { accountLabel, createStaffLoginSchema, isStaffLoginAccount, staffLoginEmail, usernameSchema } from "@/features/staff/staff-login";

const rid = "11111111-2222-3333-4444-555555555555";

describe("staff logins", () => {
  it("normalises and validates usernames", () => {
    expect(usernameSchema.parse("  Ravi.K ")).toBe("ravi.k");
    for (const bad of ["ab", "has space", "-dash", "a".repeat(33), "ravi@spoon"]) {
      expect(usernameSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("builds a private placeholder address per restaurant", () => {
    expect(staffLoginEmail(rid, "ravi")).toBe(`ravi@r-${rid}.staff.dineos.invalid`);
    expect(staffLoginEmail(rid, "ravi")).not.toBe(staffLoginEmail("99999999-2222-3333-4444-555555555555", "ravi"));
  });

  it("only treats the account made for that username and restaurant as a staff login", () => {
    expect(isStaffLoginAccount(staffLoginEmail(rid, "ravi"), rid, "ravi")).toBe(true);
    expect(isStaffLoginAccount("owner@example.com", rid, "ravi")).toBe(false);
    expect(isStaffLoginAccount(staffLoginEmail(rid, "asha"), rid, "ravi")).toBe(false);
    expect(isStaffLoginAccount(staffLoginEmail("99999999-2222-3333-4444-555555555555", "ravi"), rid, "ravi")).toBe(false);
    expect(isStaffLoginAccount(null, rid, "ravi")).toBe(false);
  });

  it("shows the username instead of the placeholder address", () => {
    expect(accountLabel(staffLoginEmail(rid, "ravi"))).toBe("ravi");
    expect(accountLabel("owner@example.com")).toBe("owner@example.com");
    expect(accountLabel(null)).toBeUndefined();
  });

  it("requires a strong enough password", () => {
    const base = { displayName: "Ravi", username: "ravi", roleId: "3f1c2b8e-5d4a-4c1e-9b7a-2e6f8d9c0a1b", branchId: null };
    expect(createStaffLoginSchema.safeParse({ ...base, password: "short1" }).success).toBe(false);
    expect(createStaffLoginSchema.safeParse({ ...base, password: "onlyletterslong" }).success).toBe(false);
    expect(createStaffLoginSchema.safeParse({ ...base, password: "waiter2026x" }).success).toBe(true);
  });
});
