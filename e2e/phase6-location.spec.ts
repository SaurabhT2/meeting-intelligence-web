import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const supabaseUrl = "https://meeting-intelligence-e2e.supabase.co";
const testOwnerId = "44444444-4444-4444-8444-444444444444";

async function signIn(page: Page) {
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: testOwnerId, aud: "authenticated", role: "authenticated",
    email: "meeting-intelligence-e2e@example.test",
    email_confirmed_at: new Date().toISOString(),
    confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {}, identities: [], created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(), is_anonymous: false,
  };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    aud: "authenticated", role: "authenticated", sub: testOwnerId,
    email: user.email, app_metadata: user.app_metadata, user_metadata: user.user_metadata,
    session_id: "e2e-session", aal: "aal1", is_anonymous: false, iat: now, exp: now + 3600,
  });
  const unsignedToken = header + "." + payload;
  const signature = createHmac("sha256", "phase6-e2e-only-signing-secret").update(unsignedToken).digest("base64url");
  const session = {
    access_token: unsignedToken + "." + signature,
    refresh_token: "e2e-refresh-token", token_type: "bearer",
    expires_in: 3600, expires_at: now + 3600, user,
  };

  await page.route(supabaseUrl + "/auth/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/user")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) });
  });
  const storageKey = "sb-" + projectRef + "-auth-token";
  await page.addInitScript(
    "window.localStorage.setItem(" + JSON.stringify(storageKey) + ", " + JSON.stringify(JSON.stringify(session)) + ");",
  );
}

test.describe("Phase 6 location intelligence browser acceptance", () => {
  test("saved venues require explicit application and the in-record map discloses external handoff", async ({ page, request }) => {
    await signIn(page, request);
    const meetingId = "11111111-1111-4111-8111-111111111111";
    const snapshotId = "22222222-2222-4222-8222-222222222222";
    const venueId = "33333333-3333-4333-8333-333333333333";
    const ownerId = "44444444-4444-4444-8444-444444444444";
    const snapshot = {
      id: snapshotId, owner_id: ownerId, meeting_id: meetingId, boundary: "start",
      precision: "approximate", latitude: 18.52, longitude: 73.856,
      venue_label: null, captured_at: "2026-12-04T08:00:00Z",
      source: "device_location", consent_version: "phase6-v1",
    };
    const venue = {
      id: venueId, owner_id: ownerId, name: "Pune Office",
      latitude: 18.52, longitude: 73.856, radius_meters: 250,
      created_at: "2026-12-04T08:01:00Z",
    };
    let savedVenues: typeof venue[] = [];
    let applied = false;

    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const method = route.request().method();
      const json = (body: unknown, status = 200) => route.fulfill({
        status, contentType: "application/json", body: JSON.stringify(body),
      });
      if (path === "/api/v1/locations/preferences" && method === "GET") {
        return json({ owner_id: ownerId, enabled: true, allow_exact: false, consent_version: "phase6-v1", updated_at: "2026-12-04T08:00:00Z" });
      }
      if (path === "/api/v1/locations/meetings" && method === "GET") {
        return json([{ id: meetingId, title: "Customer review", started_at: "2026-12-04T08:00:00Z", ended_at: null, source: "ios" }]);
      }
      if (path === "/api/v1/memory/entities") return json([]);
      if (path === "/api/v1/locations/venues" && method === "GET") return json(savedVenues);
      if (path === "/api/v1/locations/venues" && method === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ snapshot_id: snapshotId, name: "Pune Office" });
        savedVenues = [venue];
        return json(venue, 201);
      }
      if (path === "/api/v1/locations/meetings/" + meetingId + "/snapshots") return json([applied ? { ...snapshot, venue_label: "Pune Office" } : snapshot]);
      if (path === "/api/v1/locations/meetings/" + meetingId + "/consent") {
        return json({ owner_id: ownerId, meeting_id: meetingId, enabled: true, allow_exact: false, consent_version: "phase6-v1", consented_at: "2026-12-04T08:00:00Z", revoked_at: null });
      }
      if (path === "/api/v1/locations/meetings/" + meetingId + "/map") {
        return json({
          meeting_id: meetingId, status: "ok", basemap: "none",
          handoff_disclosure: "Opening a map app or website sends these coordinates to that service. Nothing is sent unless you choose to open it.",
          points: [{ boundary: "start", latitude: 18.52, longitude: 73.856, precision: "approximate", venue_label: applied ? "Pune Office" : null, captured_at: snapshot.captured_at, x: 0.5, y: 0.5, uncertainty_meters: 80, uncertainty_fraction: 0.16 }],
          labels: [], extent_meters: 500, scale_bar_meters: 100, scale_bar_fraction: 0.2, straight_line_distance_meters: null,
        });
      }
      if (path === "/api/v1/locations/snapshots/" + snapshotId + "/venue-suggestions" && method === "GET") {
        return json([{ venue_id: venueId, name: "Pune Office", distance_meters: 0, within_radius: true }]);
      }
      if (path === "/api/v1/locations/snapshots/" + snapshotId + "/venue" && method === "PUT") {
        applied = true;
        return json({ ...snapshot, venue_label: "Pune Office" });
      }
      return json({ detail: "Unexpected test API request: " + method + " " + path }, 500);
    });

    await page.goto("/locations");
    await expect(page.getByRole("heading", { name: "Contextual location" })).toBeVisible();
    await expect.poll(() => page.evaluate(
      (key) => localStorage.getItem(key),
      "sb-" + new URL(supabaseUrl).hostname.split(".")[0] + "-auth-token",
    )).not.toBeNull();
    await page.getByPlaceholder("Or paste a meeting UUID").fill(meetingId);
    await page.getByRole("button", { name: "Load meeting" }).click();
    await expect(page.getByText("No basemap: nothing is loaded from a map provider to draw this plot.")).toBeVisible();

    await page.getByLabel("Snapshot to name or match").selectOption(snapshotId);
    await page.getByLabel("Venue name").fill("Pune Office");
    await page.getByRole("button", { name: "Save as venue" }).click();
    await expect(page.getByText("Pune Office", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Suggest from my venues" }).click();
    await expect(page.getByText("Nothing is applied until you choose one.")).toBeVisible();
    await page.getByRole("button", { name: "Use this venue" }).click();
    await expect(page.getByText("Venue applied to this snapshot.")).toBeVisible();
    expect(applied).toBe(true);

    await page.getByRole("button", { name: "Open in a map app…" }).click();
    await expect(page.getByText(/Opening a map app or website sends these coordinates/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open start in OpenStreetMap" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
  });

  test("conference and offsite briefing is explicitly attached and grouped by event time zone", async ({ page, request }) => {
    await signIn(page, request);
    const meetingId = "11111111-1111-4111-8111-111111111111";
    const eventId = "55555555-5555-4555-8555-555555555555";
    const ownerId = "44444444-4444-4444-8444-444444444444";
    let events: Array<Record<string, unknown>> = [];
    let attached = false;
    const event = {
      id: eventId, owner_id: ownerId, name: "Pune Product Summit", kind: "conference",
      starts_on: "2026-12-04", ends_on: "2026-12-05", timezone: "Asia/Kolkata",
      venue_label: "Convention Centre", meeting_count: 1,
      created_at: "2026-12-04T08:00:00Z", updated_at: "2026-12-04T08:00:00Z",
    };
    const briefing = {
      event, meeting_count: 1,
      days: [{
        date: "2026-12-04", outside_event_window: false,
        meetings: [{
          meeting_id: meetingId, title: "Customer review",
          started_at: "2026-12-04T03:30:00Z", ended_at: null,
          snapshots: [{ boundary: "start", precision: "approximate", venue_label: "Hall A", captured_at: "2026-12-04T03:30:00Z" }],
        }],
        venues: ["Hall A"],
      }, { date: "2026-12-05", outside_event_window: false, meetings: [], venues: [] }],
      undated_meetings: [], venues: ["Convention Centre", "Hall A"], linked_entities: [],
      inference_policy: "Grouping is explicit: only meetings you attached to this event are included. Nothing is inferred from proximity or dates.",
    };

    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const method = route.request().method();
      const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (path === "/api/v1/locations/preferences") return json({ owner_id: ownerId, enabled: true, allow_exact: false, consent_version: "phase6-v1", updated_at: "2026-12-04T08:00:00Z" });
      if (path === "/api/v1/locations/meetings") return json([{ id: meetingId, title: "Customer review", started_at: "2026-12-04T08:00:00Z", ended_at: null, source: "web" }]);
      if (path === "/api/v1/memory/entities") return json([]);
      if (path === "/api/v1/locations/venues") return json([]);
      if (path === "/api/v1/locations/events" && method === "GET") return json(events);
      if (path === "/api/v1/locations/events" && method === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ name: "Pune Product Summit", kind: "conference", timezone: "Asia/Kolkata" });
        events = [event];
        return json(event, 201);
      }
      if (path === "/api/v1/locations/events/" + eventId + "/meetings/" + meetingId && method === "PUT") {
        attached = true;
        return route.fulfill({ status: 204, body: "" });
      }
      if (path === "/api/v1/locations/events/" + eventId + "/meetings/" + meetingId && method === "DELETE") {
        attached = false;
        return route.fulfill({ status: 204, body: "" });
      }
      if (path === "/api/v1/locations/events/" + eventId + "/briefing") {
        return json(attached ? briefing : {
          ...briefing, meeting_count: 0, venues: ["Convention Centre"], linked_entities: [],
          days: briefing.days.map((day) => ({ ...day, meetings: [], venues: [] })),
        });
      }
      if (path === "/api/v1/locations/events/" + eventId && method === "DELETE") {
        events = [];
        return route.fulfill({ status: 204, body: "" });
      }
      return json({ detail: "Unexpected test API request: " + method + " " + path }, 500);
    });

    await page.goto("/locations");
    await expect(page.getByRole("heading", { name: "Contextual location" })).toBeVisible();
    await page.getByPlaceholder("Or paste a meeting UUID").fill(meetingId);
    await page.getByLabel("Event name").fill("Pune Product Summit");
    await page.getByLabel("Event type").selectOption("conference");
    await page.getByLabel("First day").fill("2026-12-04");
    await page.getByLabel("Last day (optional)").fill("2026-12-05");
    await page.getByLabel("Time zone, for example Asia/Kolkata").fill("Asia/Kolkata");
    await page.getByRole("button", { name: "Create event" }).click();
    await expect(page.getByText("Event created. Attach meetings to it to build the briefing.")).toBeVisible();
    await page.getByRole("button", { name: "Attach loaded meeting" }).click();
    await expect(page.getByText("Meeting attached to Pune Product Summit.")).toBeVisible();
    await page.getByRole("button", { name: "Show briefing" }).click();
    await expect(page.getByText("Convention Centre, Hall A")).toBeVisible();
    await expect(page.getByText(/0?9:00(?:\\s?AM)?\\s*[·-]\\s*Customer review/)).toBeVisible();
    await expect(page.getByText(/only meetings you attached/i)).toBeVisible();

    await page.getByRole("button", { name: "Remove loaded meeting" }).click();
    await expect(page.getByText("Meeting removed from the event. The meeting itself was not changed.")).toBeVisible();
    expect(attached).toBe(false);

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete event" }).click();
    await expect(page.getByText("Event deleted. Meetings were not affected.")).toBeVisible();
    await expect(page.getByLabel("Event")).toContainText("No events yet");
    expect(events).toHaveLength(0);
  });
});
