import { expect, test } from "@playwright/test";

test.describe("Meeting Intelligence access-control acceptance", () => {
  test("workspace explains sign-in setup when Supabase is not configured", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toContainText(
      /add your supabase url and anon key to the web environment to enable sign-in/i,
    );
  });

  test("Executive Memory is private to an authenticated owner", async ({ page }) => {
    await page.goto("/memory");
    await expect(
      page.getByRole("heading", { name: "Sign in to view Executive Memory" }),
    ).toBeVisible();
    await expect(page.getByText("Owner-private memory")).toHaveCount(0);
  });

  test("Commitment Ledger requires an authenticated workspace session", async ({ page }) => {
    await page.goto("/commitments");
    await expect(
      page.getByRole("heading", { name: "Sign in to view your ledger" }),
    ).toBeVisible();
    await expect(page.getByText(/your commitments are private/i)).toBeVisible();
  });
});
