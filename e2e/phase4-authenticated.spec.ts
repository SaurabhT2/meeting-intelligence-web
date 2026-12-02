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

  test("Strategic priorities load owner-scoped lifecycle and status history", async ({ page, request }) => {
    await signIn(page, request);
    const prioritiesResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/priorities?limit=200") && response.status() === 200,
    );
    await page.goto("/memory");
    await page.getByRole("button", { name: "Strategic priorities" }).click();
    await expect(page.getByRole("heading", { name: "Strategic priorities" })).toBeVisible();
    await prioritiesResponse;
    await expect(page.getByRole("heading", { name: "Create a priority" })).toBeVisible();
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

  test("Decision conflict inbox lists owner-scoped candidates and confirms review actions", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/memory/decision-conflicts?*", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("review_state")).toBe("open");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{
        id: "22222222-2222-4222-8222-222222222222",
        owner_id: "11111111-1111-4111-8111-111111111111",
        decision_a_id: "33333333-3333-4333-8333-333333333333",
        decision_b_id: "44444444-4444-4444-8444-444444444444",
        conflict_type: "opposite_action", similarity: 0.91, reasons: ["opposite_action"],
        review_state: "open", detected_by: "rules-v1", reviewed_at: null,
        created_at: "2026-12-02T00:00:00Z", updated_at: "2026-12-02T00:00:00Z"
      }]) });
    });
    await page.route("**/api/v1/memory/decision-conflicts/22222222-2222-4222-8222-222222222222", async (route) => {
      const body = route.request().postDataJSON();
      expect(body.review_state).toBe("confirmed");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        id: "22222222-2222-4222-8222-222222222222",
        owner_id: "11111111-1111-4111-8111-111111111111",
        decision_a_id: "33333333-3333-4333-8333-333333333333",
        decision_b_id: "44444444-4444-4444-8444-444444444444",
        conflict_type: "opposite_action", similarity: 0.91, reasons: ["opposite_action"],
        review_state: "confirmed", detected_by: "rules-v1", reviewed_at: "2026-12-02T00:00:00Z",
        created_at: "2026-12-02T00:00:00Z", updated_at: "2026-12-02T00:00:00Z"
      }) });
    });
    await page.goto("/memory");
    await page.getByRole("button", { name: "Decision conflicts" }).click();
    await expect(page.getByRole("heading", { name: "Decision conflict inbox" })).toBeVisible();
    await expect(page.getByText("opposite action")).toBeVisible();
    await page.getByRole("button", { name: "Confirm conflict" }).click();
    await expect(page.getByText("Conflict confirmed. Source decisions remain unchanged.")).toBeVisible();
  });
  test("Cross-meeting risks load owner-scoped evidence and review controls", async ({ page, request }) => {
    await signIn(page, request);
    const risksResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/risks?min_severity=low") && response.status() === 200,
    );
    const reviewsResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/risk-reviews?limit=500") && response.status() === 200,
    );
    await page.goto("/memory");
    await page.getByRole("button", { name: "Cross-meeting risks" }).click();
    await expect(page.getByRole("heading", { name: "Cross-meeting risk review" })).toBeVisible();
    await Promise.all([risksResponse, reviewsResponse]);
    await expect(page.getByLabel("Minimum severity")).toBeVisible();
    await expect(page.getByText("Review state is stored separately; source records are never changed.")).toBeVisible();
  });
  test("Escalation suggestions load with review-only controls", async ({ page, request }) => {
    await signIn(page, request);
    const escalationsResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/escalations?limit=200") && response.status() === 200,
    );
    await page.goto("/memory");
    await page.getByRole("button", { name: "Escalations" }).click();
    await expect(page.getByRole("heading", { name: "Commitment and decision escalations" })).toBeVisible();
    await escalationsResponse;
    await expect(page.getByRole("button", { name: "Generate suggestions" })).toBeVisible();
    await expect(page.getByText("Suggestions never send messages.")).toBeVisible();
  });


  test("Promise-to-delivery analytics load owner-scoped reporting metrics", async ({ page, request }) => {
    await signIn(page, request);
    const deliveryResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/promise-delivery?window_days=90") && response.status() === 200,
    );
    await page.goto("/delivery");
    await expect(page.getByRole("heading", { name: "Promise to delivery" })).toBeVisible();
    await deliveryResponse;
    await expect(page.getByText("Confirmed commitments")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Delivery by owner" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Repeatedly carried forward" })).toBeVisible();
  });


  test("Meeting search applies inclusive date, meeting and speaker filters", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/library/search?*", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("query")).toBe("launch");
      expect(url.searchParams.get("from_date")).toBe("2026-11-01");
      expect(url.searchParams.get("to_date")).toBe("2026-11-30");
      expect(url.searchParams.get("meeting_id")).toBe("11111111-1111-4111-8111-111111111111");
      expect(url.searchParams.get("speaker_id")).toBe("speaker_1");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{
        meeting_id: "11111111-1111-4111-8111-111111111111",
        title: "Launch planning",
        snippet: "We agreed to launch next week.",
        rank: 0.8,
        created_at: "2026-11-15T10:00:00Z"
      }]) });
    });
    await page.goto("/");
    await page.getByLabel("Search all meetings").fill("launch");
    await page.getByLabel("From", { exact: true }).fill("2026-11-01");
    await page.getByLabel("To", { exact: true }).fill("2026-11-30");
    await page.getByLabel("Meeting").selectOption("11111111-1111-4111-8111-111111111111");
    await page.getByLabel("Speaker").fill("speaker_1");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("Launch planning")).toBeVisible();
  });

  test("Meeting search rejects reversed date ranges before making a request", async ({ page, request }) => {
    await signIn(page, request);
    let requestCount = 0;
    await page.route("**/api/v1/library/search?*", async (route) => {
      requestCount += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });
    await page.goto("/");
    await page.getByLabel("Search all meetings").fill("launch");
    await page.getByLabel("From", { exact: true }).fill("2026-11-30");
    await page.getByLabel("To", { exact: true }).fill("2026-11-01");
    await expect(page.getByRole("alert").getByText("Start date must be on or before end date.")).toBeVisible();
    expect(requestCount).toBe(0);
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
