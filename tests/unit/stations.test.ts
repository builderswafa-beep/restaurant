import { describe, expect, it } from "vitest";
import { stationAccess, stationRedirect } from "@/features/stations/stations";
import { startStation } from "@/features/stations/pos-app";
import type { Permission } from "@/lib/auth/permissions";

const role = (...perms: Permission[]) => (p: Permission) => perms.includes(p);
const kitchenStaff = role("kitchen.view", "kitchen.update", "menu.view", "orders.view");
const kitchenManager = role("kitchen.view", "kitchen.update", "menu.view", "menu.availability", "orders.view", "inventory.view", "tables.view");
const waiter = role("service.handle", "orders.view", "orders.manage", "tables.view", "tables.sessions", "menu.view", "reservations.view");
const cashier = role("billing.view", "billing.manage", "orders.view", "tables.view", "menu.view", "customers.view");
const manager = role("dashboard.view", "kitchen.view", "service.handle", "billing.view");

describe("staff screens", () => {
  it("gives each floor role only its own screen", () => {
    expect(stationAccess(kitchenStaff).stations).toEqual(["kitchen"]);
    expect(stationAccess(waiter).stations).toEqual(["waiter"]);
    expect(stationAccess(cashier).stations).toEqual(["pos"]);
    expect(stationAccess(manager).stations).toEqual(["waiter", "kitchen", "pos"]);
  });

  it("sends floor staff from admin pages to their screen", () => {
    const k = stationAccess(kitchenStaff);
    expect(stationRedirect("spoon", "", k)).toBe("/station/spoon/kitchen");
    expect(stationRedirect("spoon", "orders", k)).toBe("/station/spoon/kitchen");
    expect(stationRedirect("spoon", "menu", k)).toBe("/station/spoon/kitchen");
    expect(stationRedirect("spoon", "pos", k)).toBe("/station/spoon/kitchen");
    expect(stationRedirect("spoon", "notifications", k)).toBeNull();
    expect(stationRedirect("spoon", "tables", stationAccess(waiter))).toBe("/station/spoon/waiter");
    expect(stationRedirect("spoon", "payments", stationAccess(cashier))).toBe("/station/spoon/pos");
  });

  it("keeps the menu open for kitchen managers to mark dishes sold out", () => {
    const km = stationAccess(kitchenManager);
    expect(stationRedirect("spoon", "menu", km)).toBeNull();
    expect(stationRedirect("spoon", "inventory", km)).toBe("/station/spoon/kitchen");
  });

  it("never restricts managers and owners", () => {
    const m = stationAccess(manager);
    expect(m.stationOnly).toBe(false);
    expect(stationRedirect("spoon", "orders", m)).toBeNull();
  });
});

describe("installed app", () => {
  it("reopens the device's last screen only if this person may use it", () => {
    expect(startStation(["waiter", "kitchen", "pos"], "pos")).toBe("pos");
    expect(startStation(["waiter"], "pos")).toBe("waiter");
    expect(startStation(["waiter", "pos"], undefined)).toBe("waiter");
    expect(startStation([], "pos")).toBeUndefined();
  });
});
