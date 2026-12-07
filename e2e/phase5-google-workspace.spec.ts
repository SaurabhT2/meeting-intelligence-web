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
