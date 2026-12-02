import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

async function signIn(page: Page, request: APIRequestContext) {
  if (!supabaseUrl || !anonKey || !email || !password) {
    test.skip(true, "Authenticated E2E requires E2E_EMAIL and E2E_PASSWORD.");
  }
  const response = await request.post(
    supabaseUrl + "/auth/v1/token?grant_type=password",
    {
      headers: { apikey: anonKey! },
      data: { email: email!, password: password! },
    },
  );
  expect(response.ok(), "Supabase test-user sign-in must succeed").toBeTruthy();
  const session = await response.json();
  const projectRef = new URL(supabaseUrl!).hostname.split(".")[0];
  const storageKey = "sb-" + projectRef + "-auth-token";
  await page.addInitScript(
    ({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)),
    { key: storageKey, value: session },
  );
}

test.describe("Authenticated Phase 4 browser acceptance", () => {
  test("Executive Memory loads owner-scoped data and retention controls", async ({ page, request }) => {
    await signIn(page, request);
    const entitiesResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/entities?") && response.status() === 200,
    );
    const retentionResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/retention") && response.status() === 200,
    );
    await page.goto("/memory");
    await expect(page.getByRole("heading", { name: "Executive Memory" })).toBeVisible();
    await expect(page.getByText("Executive Memory retention")).toBeVisible();
    await expect(page.getByText("365 days")).toBeVisible();
    await Promise.all([entitiesResponse, retentionResponse]);
    await page.getByRole("button", { name: "Decision ledger" }).click();
    await expect(page.getByRole("heading", { name: "Decision ledger" })).toBeVisible();
  });

  test("Pending decision dashboard loads owner-scoped decision aging and conflict metrics", async ({ page, request }) => {
    await signIn(page, request);
    const dashboardResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/decision-dashboard") && response.status() === 200,
    );
    await page.goto("/memory");
    await expect(page.getByRole("heading", { name: "Executive Memory" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pending decision dashboard" })).toBeVisible();
    await dashboardResponse;
    await expect(page.getByText("with conflicts")).toBeVisible();
  });

  test("Commitment Ledger loads authenticated commitments", async ({ page, request }) => {
    await signIn(page, request);
    const commitmentsResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/commitments?") && response.status() === 200,
    );
    await page.goto("/commitments");
    await expect(page.getByRole("heading", { name: "Commitment Ledger" })).toBeVisible();
    await commitmentsResponse;
    await expect(page.getByText("Total current commitments")).toBeVisible();
  });
});
