import { describe, expect, it } from "vitest";
import { UPI_VPA_PATTERN, upiPayLink } from "@/lib/upi";

describe("upiPayLink", () => {
  it("builds an encoded upi://pay link with a 2-decimal amount", () => {
    expect(upiPayLink({ vpa: "spice.route@okaxis", payee: "Spice & Route", amountMinor: 123450, note: "Bill INV-7" })).toBe(
      "upi://pay?pa=spice.route@okaxis&pn=Spice%20%26%20Route&am=1234.50&cu=INR&tn=Bill%20INV-7",
    );
  });

  it("refuses bad IDs and amounts", () => {
    expect(() => upiPayLink({ vpa: "nope", payee: "x", amountMinor: 100 })).toThrow();
    expect(() => upiPayLink({ vpa: "a@okaxis", payee: "x", amountMinor: 0 })).toThrow();
    expect(() => upiPayLink({ vpa: "ab@okaxis", payee: "x", amountMinor: 12.5 })).toThrow();
  });

  it("accepts common UPI ID shapes", () => {
    for (const v of ["9876543210@ybl", "shop.name@okhdfcbank", "abc_1-2@paytm"]) expect(UPI_VPA_PATTERN.test(v)).toBe(true);
    for (const v of ["@ybl", "a b@ybl", "abc@1bank", "abc@"]) expect(UPI_VPA_PATTERN.test(v)).toBe(false);
  });
});
