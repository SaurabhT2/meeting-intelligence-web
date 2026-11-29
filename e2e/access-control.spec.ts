import { expect, test } from "@playwright/test";

test.describe("Meeting Intelligence unauthenticated access controls", () => {
  test("workspace presents the sign-in experience", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText(/sign in/i).first()).toBeVisible();
  });

  test("Executive Memory does not expose another user's data", async ({ page }) => {
    await page.goto("/memory");
    await expect(page.getByRole("heading", { name: /sign in to view your workspace/i })).toBeVisible();
    await expect(page.getByText(/owner-private memory/i)).toHaveCount(0);
  });

  test("Commitment Ledger requires an authenticated workspace session", async ({ page }) => {
    await page.goto("/commitments");
    await expect(page.getByRole("heading", { name: /sign in to view your ledger/i })).toBeVisible();
    await expect(page.getByText(/your commitments are private/i)).toBeVisible();
  });
});
