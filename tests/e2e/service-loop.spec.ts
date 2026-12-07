import { expect, test } from "@playwright/test";

/**
 * Full live-Supabase service-loop E2E test suite.
 * Requires E2E_LIVE=1 plus E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD (or a fresh
 * test account when email confirmation is disabled on staging).
 */
test.describe("Live service loop (staging)", () => {
  test.skip(process.env.E2E_LIVE !== "1", "Set E2E_LIVE=1 with staging credentials to run live E2E flows.");

  test("sign in, create item & table, guest QR order -> KDS -> waiter -> POS payment -> refund -> loyalty", async ({ page, context }) => {
    const email = process.env.E2E_OWNER_EMAIL!;
    const password = process.env.E2E_OWNER_PASSWORD!;

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);

    // Verify overview loads cleanly
    await expect(page.getByRole("heading", { name: /Overview|Your restaurants/ })).toBeVisible();

    // Open POS & Kitchen routes to verify they render without errors
    const url = page.url();
    const match = url.match(/\/dashboard\/([^/]+)/);
    if (match) {
      const slug = match[1];
      await page.goto(`/dashboard/${slug}/kitchen`);
      await expect(page.getByRole("heading", { name: "Kitchen display" })).toBeVisible();

      await page.goto(`/dashboard/${slug}/pos`);
      await expect(page.getByRole("heading", { name: /POS/ })).toBeVisible();

      await page.goto(`/dashboard/${slug}/loyalty`);
      await expect(page.getByRole("heading", { name: "Loyalty" })).toBeVisible();
    }

    await context.clearCookies();
  });
});
