import { describe, expect, it } from "vitest";
import { tableShort, tableTitle } from "@/lib/table-label";

describe("tableTitle", () => {
  it("never doubles the word Table", () => {
    expect(tableTitle("Table 2")).toBe("Table 2");
    expect(tableTitle("table 12")).toBe("Table 12");
    expect(tableTitle("2")).toBe("Table 2");
    expect(tableTitle("Patio A")).toBe("Table Patio A");
    expect(tableTitle("Table")).toBe("Table");
  });
});

describe("tableShort", () => {
  it("shows the table number, not 'Tab'", () => {
    expect(tableShort("Table 8")).toBe("8");
    expect(tableShort("T12")).toBe("T12");
    expect(tableShort("Rooftop")).toBe("Roo");
  });
});
