import { expect, test } from "@playwright/test";

test.describe("Public & Auth smoke", () => {
  test("landing page, login, and signup render with zero console or page errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("From the first scan at the table");
    await expect(page.getByRole("link", { name: "Set up your restaurant" })).toBeVisible();

    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();

    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByLabel("Full name")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("protected routes redirect signed-out visitors to /login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

    await page.goto("/platform");
    await expect(page).toHaveURL(/\/login\?next=%2Fplatform/);
  });

  test("public guest API enforces cookie and same-origin checks", async ({ request }) => {
    const sessionRes = await request.get("/api/public/session");
    expect(sessionRes.status()).toBe(401);

    const crossOriginOrder = await request.post("/api/public/orders", {
      headers: { origin: "https://untrusted.example" },
      data: {},
    });
    expect(crossOriginOrder.status()).toBe(403);

    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean };
    expect(health.ok).toBe(true);
  });
});
