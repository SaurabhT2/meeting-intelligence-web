import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
const otherEmail = process.env.E2E_OTHER_EMAIL;
const otherPassword = process.env.E2E_OTHER_PASSWORD;

async function signInAs(
  page: Page,
  request: APIRequestContext,
  userEmail: string,
  userPassword: string,
) {
  if (!supabaseUrl || !anonKey) {
    test.skip(true, "Authenticated E2E requires the isolated local Supabase configuration.");
  }
  const response = await request.post(
    supabaseUrl + "/auth/v1/token?grant_type=password",
    {
      headers: { apikey: anonKey! },
      data: { email: userEmail, password: userPassword },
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

async function signIn(page: Page, request: APIRequestContext) {
  if (!email || !password) {
    test.skip(true, "Authenticated E2E requires E2E_EMAIL and E2E_PASSWORD.");
  }
  await signInAs(page, request, email!, password!);
}

test.describe("Authenticated Phase 4 browser acceptance", () => {
  test("Home is only a New/Prior launch surface and Command Center stays in mobile flow", async ({ page, request }) => {
    await signIn(page, request);
    await page.setViewportSize({ width: 390, height: 844 });
    const homeRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/api\/v1\/(library|assistant|workflows|notes\/templates)|\/rest\/v1\/(transcription_jobs|meetings)/.test(request.url())) homeRequests.push(request.url());
    });
    await page.goto("/");
    await page.waitForTimeout(500);
    expect(homeRequests, "Home must not preload meeting-library or workflow data").toEqual([]);
    await expect(page.locator('a.home-quick-action[href="/new"]')).toBeVisible();
    await expect(page.locator('a.home-quick-action[href="/prior"]')).toBeVisible();
    await expect(page.getByRole("region", { name: "Prior meetings" })).toHaveCount(0);
    await expect(page.getByLabel("Meeting ID")).toHaveCount(0);
    await expect(page.getByText("Library overview, search and filters")).toHaveCount(0);
    const commandCenter = page.locator(".command-center");
    await expect(commandCenter).toBeVisible();
    expect(await commandCenter.evaluate((element) => getComputedStyle(element).position)).toMatch(/^(static|relative)$/);
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await commandCenter.evaluate((element) => getComputedStyle(element).position)).toMatch(/^(static|relative)$/);
    const homeCards = page.locator(".home-quick-action");
    expect(await homeCards.count()).toBe(2);
    const cardText = await homeCards.allTextContents();
    expect(cardText[0]).toContain("New meeting");
    expect(cardText[1]).toContain("Prior meetings");
    expect(await page.locator(".home-quick-actions").evaluate((element) =>
      getComputedStyle(element).gridTemplateColumns.split(" ").length,
    )).toBe(2);
    const cardBounds = await homeCards.evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, bottom: rect.bottom };
    }));
    expect(cardBounds[1].left).toBeGreaterThan(cardBounds[0].left);
    const commandCenterBounds = await commandCenter.boundingBox();
    expect(commandCenterBounds).not.toBeNull();
    expect(cardBounds[0].top - (commandCenterBounds!.y + commandCenterBounds!.height)).toBeGreaterThan(20);

    await page.locator('a.home-quick-action[href="/new"]').click();
    await expect(page).toHaveURL(/new$/);
    await expect(page.locator(".command-center")).toBeVisible();
    await expect(page.locator(".command-center")).toHaveCount(1);
    await page.goto("/");
    await page.locator('a.home-quick-action[href="/prior"]').click();
    await expect(page).toHaveURL(/prior$/);
    await expect(page.getByRole("region", { name: "Prior meetings" })).toBeVisible();
    await expect(page.locator(".command-center")).toBeVisible();
    await expect(page.locator(".command-center")).toHaveCount(1);
    await expect(page.getByLabel("Meeting ID")).toBeVisible();
    const disclosure = page.locator("details.prior-meeting-tools");
    await expect(disclosure).not.toHaveAttribute("open", "");
    await page.getByText("Library overview, search and filters").click();
    await expect(disclosure).toHaveAttribute("open", "");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.locator(".recording-overview").evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(2);
    expect(await page.locator(".prior-search-form .form-row").first().evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(1);
    await expect(page.locator(".recording-filters")).toHaveCSS("overflow-x", "auto");
  });

  test("Executive Memory loads owner-scoped data and retention controls", async ({ page, request }) => {
    await signIn(page, request);
    const entitiesResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/entities?") && response.status() === 200,
    );
    const retentionResponse = page.waitForResponse(
      (response) => response.url().includes("/api/v1/memory/retention") && response.status() === 200,
    );
    await page.goto("/memory");
    await expect(page.getByRole("heading", { level: 1, name: "Executive Memory" })).toBeVisible();
    await expect(page.getByText("Executive Memory retention")).toBeVisible();
    await expect(page.getByText("365 days", { exact: true }).first()).toBeVisible();
    await Promise.all([entitiesResponse, retentionResponse]);
    await page.getByRole("button", { name: "Decision ledger", exact: true }).click();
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
    await expect(page.getByRole("heading", { level: 1, name: "Executive Memory" })).toBeVisible();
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
    await expect(page.getByText("Confirmed commitments", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Delivery by owner" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Repeatedly carried forward" })).toBeVisible();
  });


  test("Meeting search applies date, meeting, speaker and confirmed entity filters", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/library/search?*", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("query")).toBe("launch");
      expect(url.searchParams.get("from_date")).toBe("2026-11-01");
      expect(url.searchParams.get("to_date")).toBe("2026-11-30");
      expect(url.searchParams.get("meeting_id")).toBe("11111111-1111-4111-8111-111111111111");
      expect(url.searchParams.get("speaker_id")).toBe("speaker_1");
      expect(url.searchParams.get("participant")).toBe("Alex Chen");
      expect(url.searchParams.get("customer")).toBe("Acme Corp");
      expect(url.searchParams.get("project")).toBe("Atlas");
      expect(url.searchParams.get("topic")).toBe("Launch");
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{
        meeting_id: "11111111-1111-4111-8111-111111111111",
        title: "Launch planning",
        snippet: "We agreed to launch next week.",
        rank: 0.8,
        created_at: "2026-11-15T10:00:00Z"
      }]) });
    });
    await page.goto("/prior");
    await page.getByText("Library overview, search and filters").click();
    await page.getByLabel("Search all meetings").fill("launch");
    await page.getByLabel("From", { exact: true }).fill("2026-11-01");
    await page.getByLabel("To", { exact: true }).fill("2026-11-30");
    await page.locator("#search-meeting-id").selectOption("11111111-1111-4111-8111-111111111111");
    await page.getByLabel("Speaker").fill("speaker_1");
    await page.getByLabel("Participant").fill("Alex Chen");
    await page.getByLabel("Customer").fill("Acme Corp");
    await page.getByLabel("Project").fill("Atlas");
    await page.getByLabel("Topic").fill("Launch");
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
    await page.goto("/prior");
    await page.getByText("Library overview, search and filters").click();
    await page.getByLabel("Search all meetings").fill("launch");
    await page.getByLabel("From", { exact: true }).fill("2026-11-30");
    await page.getByLabel("To", { exact: true }).fill("2026-11-01");
    await expect(page.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(requestCount).toBe(0);
  });

  test("Custom notes templates support owner-scoped create, edit, delete and built-in protection", async ({ page, request }) => {
    await signIn(page, request);
    const customId = "55555555-5555-4555-8555-555555555555";
    const builtInId = "00000000-0000-0000-0000-000000000001";
    let custom = {
      id: customId, owner_id: "11111111-1111-4111-8111-111111111111",
      name: "E2E Custom Template", description: "Custom meeting summary template",
      prompt: "Focus on decisions", is_builtin: false,
      sections: [{ key: "decisions", heading: "Decisions" }],
      created_at: "2026-12-02T00:00:00Z", updated_at: "2026-12-02T00:00:00Z"
    };
    let createCount = 0;
    let updateCount = 0;
    let deleteCount = 0;
    let builtInWriteCount = 0;
    const meetingId = "11111111-1111-4111-8111-111111111111";
    await page.route(`**/api/v1/meetings/${meetingId}**`, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/notes/status")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            meeting_id: meetingId, job_id: null, status: "not_started",
            artifact_id: null, generated_by: null, error_code: null,
          }),
        });
        return;
      }
      if (path.endsWith("/notes")) {
        await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "No saved notes." }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          meeting_id: meetingId, title: "E2E Template Fixture Meeting", source: "web",
          started_at: null, ended_at: null, transcript_id: null, transcript: null,
          language: null, model: null, segments: [], speakers: [],
          diarization_provider: null, diarization_model: null,
          created_at: "2026-12-07T10:00:00Z",
        }),
      });
    });
    await page.route("**/api/v1/notes/templates**", async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (method === "GET") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([
          custom,
          { ...custom, id: builtInId, owner_id: null, name: "Built-in Executive", is_builtin: true }
        ]) });
        return;
      }
      if (url.pathname.endsWith("/notes/templates") && method === "POST") {
        createCount += 1;
        const body = route.request().postDataJSON();
        expect(body.name).toBe("E2E Custom Template");
        expect(body.prompt).toBe("Focus on decisions");
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(custom) });
        return;
      }
      if (url.pathname.endsWith("/notes/templates/" + customId) && method === "PUT") {
        updateCount += 1;
        const body = route.request().postDataJSON();
        expect(body.name).toBe("E2E Custom Template Edited");
        expect(body.prompt).toBe("Focus on risks and decisions");
        custom = { ...custom, ...body, updated_at: "2026-12-02T00:01:00Z" };
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(custom) });
        return;
      }
      if (url.pathname.endsWith("/notes/templates/" + customId) && method === "DELETE") {
        deleteCount += 1;
        await route.fulfill({ status: 204, body: "" });
        return;
      }
      if (url.pathname.endsWith("/notes/templates/" + builtInId) && (method === "PUT" || method === "DELETE")) {
        builtInWriteCount += 1;
        await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ detail: "Built-in templates are read-only." }) });
        return;
      }
      await route.continue();
    });
    await page.goto("/prior");
    await expect(page.getByRole("heading", { name: "Prior meetings" })).toBeVisible();
    await page.getByLabel("Meeting ID").fill(meetingId);
    await page.getByRole("button", { name: "Find meeting" }).click();
    await expect(page.getByRole("heading", { name: "E2E Template Fixture Meeting" })).toBeVisible();
    const detailTabs = page.getByRole("navigation", { name: "Meeting detail sections" });
    for (const tab of ["Overview", "Insights", "Actions", "Transcript", "Audio"]) {
      await expect(detailTabs.getByRole("button", { name: tab, exact: true })).toBeVisible();
    }
    await expect(detailTabs.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
    await detailTabs.getByRole("button", { name: "Insights", exact: true }).click();
    await expect(page.getByText("Insights are being prepared")).toBeVisible();
    await detailTabs.getByRole("button", { name: "Actions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Confirmed commitments and assigned actions" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Suggested follow-ups — review before assigning" })).toBeVisible();
    await detailTabs.getByRole("button", { name: "Transcript", exact: true }).click();
    await expect(page.getByText("Transcript unavailable.")).toBeVisible();
    await detailTabs.getByRole("button", { name: "Audio", exact: true }).click();
    await expect(page.getByRole("button", { name: "Load original audio" })).toBeVisible();
    await page.locator("details.meeting-detail-settings > summary").click();
    await expect(page.locator("details.meeting-detail-settings")).toHaveAttribute("open", "");
    await page.getByLabel("Meeting ID").fill(meetingId);
    await page.getByRole("button", { name: "Find meeting" }).click();
    await expect(detailTabs.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("details.meeting-detail-settings")).not.toHaveAttribute("open", "");
    await page.locator("details.meeting-detail-settings > summary").click();
    await page.getByLabel("Create custom template").fill("E2E Custom Template");
    await page.getByLabel("AI instructions").fill("Focus on decisions");
    await page.locator("#new-template-sections").fill("Decisions");
    await page.getByRole("button", { name: "Create template" }).click();
    await expect.poll(() => createCount).toBe(1);
    await expect(page.locator(".notes-summary").filter({ hasText: "E2E Custom Template" }).first()).toBeVisible();
    const customCard = page.locator(".notes-summary").filter({ hasText: "E2E Custom Template" }).first();
    await customCard.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Edit custom template").fill("E2E Custom Template Edited");
    await page.getByLabel("AI instructions").fill("Focus on risks and decisions");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => updateCount).toBe(1);
    await expect(page.locator(".notes-summary").filter({ hasText: "E2E Custom Template Edited" }).first()).toBeVisible();
    const editedCard = page.locator(".notes-summary").filter({ hasText: "E2E Custom Template Edited" }).first();
    await editedCard.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog", { name: "Delete custom template?" })).toBeVisible();
    await page.getByRole("button", { name: "Confirm delete" }).click();
    await expect.poll(() => deleteCount).toBe(1);
    await expect(page.locator(".notes-summary").filter({ hasText: "E2E Custom Template Edited" })).toHaveCount(0);
    expect(builtInWriteCount).toBe(0);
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

  test("Commitment Ledger isolates records between two authenticated owners", async ({ browser, request }) => {
    if (!email || !password || !otherEmail || !otherPassword) {
      test.skip(true, "Two-owner acceptance requires both isolated local Supabase test identities.");
    }
    const ownerOneContext = await browser.newContext();
    const ownerTwoContext = await browser.newContext();
    try {
      const ownerOnePage = await ownerOneContext.newPage();
      const ownerTwoPage = await ownerTwoContext.newPage();
      await signInAs(ownerOnePage, request, email!, password!);
      await signInAs(ownerTwoPage, request, otherEmail!, otherPassword!);
      // Init scripts populate storage on the first real origin navigation; about:blank
      // deliberately does not expose localStorage.
      await ownerOnePage.goto("/");
      await ownerTwoPage.goto("/");

      const accessToken = async (page: Page) => page.evaluate(() => {
        const entry = Object.entries(window.localStorage).find(([key]) => key.includes("auth-token"));
        if (!entry) throw new Error("Supabase auth token was not persisted in this browser context.");
        return (JSON.parse(entry[1]) as { access_token?: string }).access_token ?? "";
      });
      const ownerOneToken = await accessToken(ownerOnePage);
      const ownerTwoToken = await accessToken(ownerTwoPage);
      expect(ownerOneToken).not.toBe("");
      expect(ownerTwoToken).not.toBe("");
      expect(ownerOneToken).not.toBe(ownerTwoToken);

      const ownerOneRequest = ownerOnePage.waitForRequest((request) =>
        request.url().includes("/api/v1/commitments?"),
      );
      await ownerOnePage.goto("/commitments");
      const ownerOneApiRequest = await ownerOneRequest;
      expect(ownerOneApiRequest.headers().authorization).toBe(`Bearer ${ownerOneToken}`);
      await expect(ownerOnePage.getByRole("heading", { name: "Commitment Ledger" })).toBeVisible();
      await expect(ownerOnePage.getByText("Owner one private commitment", { exact: true })).toBeVisible();
      await expect(ownerOnePage.getByText("Owner two private commitment", { exact: true })).toHaveCount(0);

      const ownerTwoRequest = ownerTwoPage.waitForRequest((request) =>
        request.url().includes("/api/v1/commitments?"),
      );
      await ownerTwoPage.goto("/commitments");
      const ownerTwoApiRequest = await ownerTwoRequest;
      expect(ownerTwoApiRequest.headers().authorization).toBe(`Bearer ${ownerTwoToken}`);
      await expect(ownerTwoPage.getByRole("heading", { name: "Commitment Ledger" })).toBeVisible();
      await expect(ownerTwoPage.getByText("Owner two private commitment", { exact: true })).toBeVisible();
      await expect(ownerTwoPage.getByText("Owner one private commitment", { exact: true })).toHaveCount(0);
    } finally {
      await ownerOneContext.close();
      await ownerTwoContext.close();
    }
  });
});
