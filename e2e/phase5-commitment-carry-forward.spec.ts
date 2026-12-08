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

test("Commitment Ledger discovers and explicitly approves carry-forward suggestions", async ({ page, request }) => {
  await signIn(page, request);
  const targetMeetingId = "22222222-2222-4222-8222-222222222222";
  const sourceMeetingId = "11111111-1111-4111-8111-111111111111";
  const source = {
    id: "33333333-3333-4333-8333-333333333333",
    owner_id: "11111111-1111-4111-8111-111111111111",
    meeting_id: sourceMeetingId,
    text: "Send the revised proposal",
    assignee: "Alex",
    due_date: "2026-12-15",
    status: "open",
    evidence_start_seconds: null,
    carried_from: null,
    carried_to: null,
    review_state: "confirmed",
    closure_evidence: null,
    closed_by: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    completed_at: null,
  };
  let carried = false;
  let suggestionReads = 0;

  await page.route("**/rest/v1/meetings?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{
        id: targetMeetingId,
        title: "Weekly follow-up",
        created_at: "2026-12-07T10:00:00Z",
      }]),
    });
  });
  await page.route("**/api/v1/commitments?include_history=false&limit=200", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(carried ? [] : [source]),
    });
  });
  await page.route("**/api/v1/commitments/carry-forward-suggestions?*", async (route) => {
    suggestionReads += 1;
    const url = new URL(route.request().url());
    expect(url.searchParams.get("meeting_id")).toBe(targetMeetingId);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(carried ? [] : [source]),
    });
  });
  await page.route("**/api/v1/commitments/33333333-3333-4333-8333-333333333333/carry-forward", async (route) => {
    expect(route.request().method()).toBe("POST");
    const payload = route.request().postDataJSON();
    expect(payload.meeting_id).toBe(targetMeetingId);
    expect(payload.update_due_date).toBe(false);
    carried = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...source,
        id: "44444444-4444-4444-8444-444444444444",
        meeting_id: targetMeetingId,
        carried_from: source.id,
      }),
    });
  });

  await page.goto("/commitments");
  await expect(page.getByRole("heading", { name: "Commitment Ledger" })).toBeVisible();
  await page.getByLabel("Prepare commitments for").selectOption(targetMeetingId);
  await expect(page.getByText("Send the revised proposal", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Owner: Alex", { exact: true }).first()).toBeVisible();
  expect(suggestionReads).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Approve carry-forward" }).click();
  await expect(page.getByText("Commitment carried forward to the selected meeting.")).toBeVisible();
  await expect(page.getByText("No eligible open commitments were found for this meeting.")).toBeVisible();
});
