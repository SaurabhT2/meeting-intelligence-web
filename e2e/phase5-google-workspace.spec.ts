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

const providers = [
  { provider: "gmail", category: "email", mode: "OAuth", status: "available" },
  { provider: "google_calendar", category: "calendar", mode: "OAuth", status: "available" },
];

test.describe("P5-17 Google Workspace connection", () => {
  test("connect action starts the narrow Google OAuth flow", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/integrations/providers", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ providers, connections: [], webhooks: [] }),
      });
    });
    await page.route("**/api/v1/notifications/preferences", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          timezone: "Asia/Kolkata",
          reminders_enabled: true,
          push_enabled: false,
          reminder_lead_days: [1, 0],
        }),
      });
    });
    let startCount = 0;
    await page.route("**/api/v1/integrations/oauth/google/start", async (route) => {
      expect(route.request().method()).toBe("POST");
      startCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=e2e",
          requested_scopes: [
            "openid",
            "email",
            "profile",
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/calendar.events",
          ],
          expires_in_seconds: 600,
        }),
      });
    });
    await page.route("https://accounts.google.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body><h1>Mock Google OAuth</h1></body></html>",
      });
    });

    await page.goto("/integrations");
    await expect(page.getByRole("heading", { name: "Google Workspace" })).toBeVisible();
    await page.getByRole("button", { name: "Connect Google" }).click();
    await expect(page.getByRole("heading", { name: "Mock Google OAuth" })).toBeVisible();
    expect(startCount).toBe(1);
  });

  test("connected Google account is surfaced without exposing credentials", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/integrations/providers", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          providers,
          connections: [
            {
              id: "gmail-connection",
              provider: "gmail",
              status: "connected",
              granted_scopes: ["https://www.googleapis.com/auth/gmail.send"],
              external_account_id: "e2e-owner@example.test",
              metadata: { email: "e2e-owner@example.test" },
            },
            {
              id: "calendar-connection",
              provider: "google_calendar",
              status: "connected",
              granted_scopes: ["https://www.googleapis.com/auth/calendar.events"],
              external_account_id: "e2e-owner@example.test",
              metadata: { email: "e2e-owner@example.test" },
            },
          ],
          webhooks: [],
        }),
      });
    });
    await page.route("**/api/v1/notifications/preferences", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          timezone: "Asia/Kolkata",
          reminders_enabled: true,
          push_enabled: false,
          reminder_lead_days: [1, 0],
        }),
      });
    });

    await page.goto("/integrations");
    await expect(page.getByText("Google Workspace connection active.")).toBeVisible();
    await expect(page.getByText(/e2e-owner@example\.test/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Reconnect Google" })).toBeVisible();
  });
});



test.describe("P5-13 Google Calendar synchronization", () => {
  test("shows owner-scoped sync status and allows a bounded manual sync", async ({ page, request }) => {
    await signIn(page, request);
    await page.route("**/api/v1/integrations/providers", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          providers,
          connections: [{
            id: "calendar-connection",
            provider: "google_calendar",
            status: "connected",
            granted_scopes: ["https://www.googleapis.com/auth/calendar.events"],
            external_account_id: "calendar-owner@example.test",
            metadata: { email: "calendar-owner@example.test" },
          }],
          webhooks: [],
        }),
      });
    });
    await page.route("**/api/v1/notifications/preferences", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          timezone: "Asia/Kolkata",
          reminders_enabled: true,
          push_enabled: false,
          reminder_lead_days: [1, 0],
        }),
      });
    });
    await page.route("**/api/v1/integrations/google/calendar/sync-state", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider: "google_calendar",
          status: "synced",
          has_sync_cursor: true,
          has_pending_page: false,
          last_synced_at: "2026-12-25T10:00:00Z",
          last_attempt_at: "2026-12-25T10:00:00Z",
          next_sync_at: "2026-12-25T10:15:00Z",
          last_error: null,
        }),
      });
    });
    await page.route("**/api/v1/integrations/google/calendar/synced-events?limit=50", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          provider_event_id: "event-1",
          status: "confirmed",
          summary: "Architecture review",
          start_value: "2026-12-26T10:00:00+05:30",
          end_value: "2026-12-26T10:30:00+05:30",
          html_link: "https://calendar.google.com/calendar/event?eid=event-1",
          etag: '"calendar-etag-v1"',
        }]),
      });
    });
    let syncCalls = 0;
    let proposedAction: Record<string, unknown> | null = null;
    await page.route("**/api/v1/workflows/actions", async (route) => {
      proposedAction = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "action-calendar-update", status: "pending_approval" }),
      });
    });
    await page.route("**/api/v1/integrations/google/calendar/sync", async (route) => {
      expect(route.request().method()).toBe("POST");
      syncCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider: "google_calendar",
          status: "synced",
          pages_processed: 1,
          events_upserted: 1,
          has_more: false,
          last_synced_at: "2026-12-25T10:05:00Z",
        }),
      });
    });

    await page.goto("/integrations");
    await expect(page.getByRole("heading", { name: "Google Calendar sync" })).toBeVisible();
    await expect(page.getByText("Architecture review")).toBeVisible();
    await page.getByRole("button", { name: "Sync now" }).click();
    await expect(page.getByText(/Calendar sync synced: processed 1 page/)).toBeVisible();
    expect(syncCalls).toBe(1);

    await page.getByRole("textbox", { name: "New title for Architecture review" }).fill("Architecture review - revised");
    await page.getByRole("button", { name: "Propose update" }).click();
    await expect(page.getByText(/Calendar update proposed/)).toBeVisible();
    expect(proposedAction).toMatchObject({
      action_type: "update_calendar_event",
      destination: "calendar",
      payload: {
        event_id: "event-1",
        expected_etag: '"calendar-etag-v1"',
        updates: { summary: "Architecture review - revised" },
        send_updates: "none",
      },
    });

    await page.getByRole("button", { name: "Propose deletion" }).click();
    await expect(page.getByText(/Calendar deletion proposed/)).toBeVisible();
    expect(proposedAction).toMatchObject({
      action_type: "delete_calendar_event",
      destination: "calendar",
      payload: {
        event_id: "event-1",
        expected_etag: '"calendar-etag-v1"',
        send_updates: "none",
      },
    });
  });
});
