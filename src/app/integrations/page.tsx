"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, CircleAlert, Copy, Link2, LoaderCircle, Save, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";

import { ApiRequestError, apiConfigured, apiRequest } from "@/lib/api";
import { supabase } from "@/lib/supabase";

type Provider = {
  provider: string;
  category: string;
  mode: string;
  status: string;
};
type CaptureProvider = {
  provider: string;
  display_name: string;
  readiness: string;
  supported_modes: string[];
  available_artifacts: string[];
  zero_cost_path_verified: boolean;
  notes: string;
};
type CaptureConnection = {
  id: string;
  provider: string;
  status: string;
  granted_scopes: string[];
  external_account_id: string;
  metadata?: Record<string, unknown>;
};
type CalendarMeetCandidate = {
  calendar_event_id: string | null;
  title: string;
  start: Record<string, string> | null;
  end: Record<string, string> | null;
  space_resource_name: string;
};
type CaptureSubscription = {
  id: string;
  provider_resource_name: string;
  workspace_subscription_name: string | null;
  workspace_operation_name: string | null;
  status: string;
  expires_at: string | null;
};
type CalendarSyncState = {
  provider: string;
  status: string;
  has_sync_cursor: boolean;
  has_pending_page: boolean;
  last_synced_at: string | null;
  last_attempt_at: string | null;
  next_sync_at: string | null;
  last_error: string | null;
};
type SyncedCalendarEvent = {
  provider_event_id: string;
  status: string;
  summary: string | null;
  start_value: string | null;
  end_value: string | null;
  html_link: string | null;
  etag: string | null;
};
type IntegrationConnection = {
  id: string;
  provider: string;
  status: string;
  granted_scopes: string[];
  external_account_id?: string | null;
  metadata?: Record<string, unknown>;
};
type IntegrationResponse = {
  providers: Provider[];
  connections: IntegrationConnection[];
  webhooks: Webhook[];
};
type Webhook = {
  id: string;
  name: string;
  target_url: string;
  event_types: string[];
  enabled: boolean;
  created_at: string;
};
type Preferences = {
  timezone: string;
  reminders_enabled: boolean;
  push_enabled: boolean;
  reminder_lead_days: number[];
};

export default function IntegrationsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<IntegrationResponse | null>(null);
  const [captureProviders, setCaptureProviders] = useState<CaptureProvider[]>([]);
  const [captureConnections, setCaptureConnections] = useState<CaptureConnection[]>([]);
  const [captureSyncSummary, setCaptureSyncSummary] = useState("");
  const [calendarMeetCandidates, setCalendarMeetCandidates] = useState<CalendarMeetCandidate[]>([]);
  const [calendarDiscoverySummary, setCalendarDiscoverySummary] = useState("");
  const [calendarSyncState, setCalendarSyncState] = useState<CalendarSyncState | null>(null);
  const [syncedCalendarEvents, setSyncedCalendarEvents] = useState<SyncedCalendarEvent[]>([]);
  const [calendarSyncSummary, setCalendarSyncSummary] = useState("");
  const [calendarEventTitleDrafts, setCalendarEventTitleDrafts] = useState<Record<string, string>>({});
  const [captureSubscriptions, setCaptureSubscriptions] = useState<CaptureSubscription[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({
    timezone: "UTC",
    reminders_enabled: true,
    push_enabled: false,
    reminder_lead_days: [1, 0],
  });
  const [name, setName] = useState("Meeting Intelligence webhook");
  const [targetUrl, setTargetUrl] = useState("");
  const [eventTypes, setEventTypes] = useState("action.execution_succeeded,approval.granted");
  const [createdSecret, setCreatedSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const captureReturn = params.get("meeting_capture");
    if (!captureReturn) return;
    const message = captureReturn === "calendar_connected"
      ? "Read-only Calendar access connected. You can now discover upcoming Google Meet meetings."
      : "Google Meet connected. You can now sync your meeting transcripts.";
    void Promise.resolve().then(() => setNotice(message));
    params.delete("meeting_capture");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data: result }) => {
      if (active) { setSession(result.session); setAuthReady(true); }
    }).catch(() => { if (active) setAuthReady(true); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  const token = session?.access_token ?? null;

  const load = useCallback(async () => {
    if (!token) return;
    setError("");
    try {
      const [integrations, savedPreferences] = await Promise.all([
        apiRequest<IntegrationResponse>("/api/v1/integrations/providers", token),
        apiRequest<Preferences>("/api/v1/notifications/preferences", token),
      ]);
      setData(integrations);
      setPreferences(savedPreferences);
      const calendarConnected = integrations.connections.some(
        (connection) => connection.provider === "google_calendar" && connection.status === "connected",
      );
      if (calendarConnected) {
        const [syncState, syncedEvents] = await Promise.all([
          apiRequest<CalendarSyncState>("/api/v1/integrations/google/calendar/sync-state", token)
            .catch(() => null),
          apiRequest<SyncedCalendarEvent[]>("/api/v1/integrations/google/calendar/synced-events?limit=50", token)
            .catch(() => []),
        ]);
        setCalendarSyncState(syncState);
        setSyncedCalendarEvents(syncedEvents);
      } else {
        setCalendarSyncState(null);
        setSyncedCalendarEvents([]);
      }
      const [captureDirectory, captureConnectionList, subscriptionList] = await Promise.all([
        apiRequest<{ providers: CaptureProvider[] }>("/api/v1/meeting-capture/providers", token)
          .catch(() => ({ providers: [] })),
        apiRequest<{ connections: CaptureConnection[] }>("/api/v1/meeting-capture/connections", token)
          .catch(() => ({ connections: [] })),
        apiRequest<{ subscriptions: CaptureSubscription[] }>(
          "/api/v1/meeting-capture/google-meet/subscriptions",
          token,
        ).catch(() => ({ subscriptions: [] })),
      ]);
      setCaptureProviders(captureDirectory.providers);
      setCaptureConnections(captureConnectionList.connections);
      setCaptureSubscriptions(subscriptionList.subscriptions);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load integrations.");
    }
  }, [token]);

  useEffect(() => {
    if (!token || !apiConfigured) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [token, load]);

  const connectGoogleWorkspace = async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{
        authorization_url: string;
        requested_scopes: string[];
      }>("/api/v1/integrations/oauth/google/start", token, { method: "POST" });
      window.location.assign(result.authorization_url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start Google Workspace authorization.");
      setBusy(false);
    }
  };


  const proposeCalendarEventUpdate = async (event: SyncedCalendarEvent) => {
    if (!token || !event.etag) return;
    const summary = (calendarEventTitleDrafts[event.provider_event_id] || "").trim();
    if (!summary) {
      setError("Enter the revised event title before proposing an update.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/v1/workflows/actions", token, {
        method: "POST",
        body: JSON.stringify({
          workflow_type: "calendar_event_update",
          trigger_type: "user",
          action_type: "update_calendar_event",
          destination: "calendar",
          payload: {
            event_id: event.provider_event_id,
            expected_etag: event.etag,
            updates: { summary },
            send_updates: "none",
          },
          evidence: [{
            source: "google_calendar",
            event_id: event.provider_event_id,
            event_etag: event.etag,
          }],
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setNotice("Calendar update proposed. It will not be applied until you approve it in My Actions.");
      setCalendarEventTitleDrafts((current) => ({ ...current, [event.provider_event_id]: "" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to propose the Calendar update.");
    } finally {
      setBusy(false);
    }
  };

  const proposeCalendarEventDeletion = async (event: SyncedCalendarEvent) => {
    if (!token || !event.etag) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/v1/workflows/actions", token, {
        method: "POST",
        body: JSON.stringify({
          workflow_type: "calendar_event_delete",
          trigger_type: "user",
          action_type: "delete_calendar_event",
          destination: "calendar",
          payload: {
            event_id: event.provider_event_id,
            expected_etag: event.etag,
            send_updates: "none",
          },
          evidence: [{
            source: "google_calendar",
            event_id: event.provider_event_id,
            event_etag: event.etag,
          }],
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setNotice("Calendar deletion proposed. The event will remain unchanged unless you approve it in My Actions.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to propose the Calendar deletion.");
    } finally {
      setBusy(false);
    }
  };

  const syncGoogleCalendar = async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    setCalendarSyncSummary("");
    try {
      const result = await apiRequest<{
        status: string;
        pages_processed: number;
        events_upserted: number;
        has_more: boolean;
        last_synced_at?: string;
      }>("/api/v1/integrations/google/calendar/sync", token, { method: "POST" });
      setCalendarSyncSummary(
        `Calendar sync ${result.status}: processed ${result.pages_processed} page(s), saved ${result.events_upserted} event(s).${result.has_more ? " More pages remain; continue the sync to finish the current batch." : ""}`,
      );
      await load();
    } catch (cause) {
      const diagnostic = cause instanceof ApiRequestError
        ? `${cause.message} [${cause.code}${cause.requestId ? ` · request ${cause.requestId}` : ""}]`
        : cause instanceof Error ? cause.message : "Google Calendar sync failed.";
      setError(diagnostic);
    } finally {
      setBusy(false);
    }
  };

  const connectGoogleMeet = async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ authorization_url: string }>(
        "/api/v1/meeting-capture/google-meet/oauth/start",
        token,
        { method: "POST" },
      );
      window.location.assign(result.authorization_url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start Google Meet authorization.");
      setBusy(false);
    }
  };


  const connectGoogleMeetCalendar = async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ authorization_url: string }>(
        "/api/v1/meeting-capture/google-meet/calendar/oauth/start",
        token,
        { method: "POST" },
      );
      window.location.assign(result.authorization_url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start read-only Calendar consent.");
      setBusy(false);
    }
  };

  const discoverUpcomingGoogleMeet = async (connectionId: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    setCalendarDiscoverySummary("");
    setCalendarMeetCandidates([]);
    try {
      const timeMin = new Date();
      const timeMax = new Date(timeMin.getTime() + 30 * 24 * 60 * 60 * 1000);
      const query = new URLSearchParams({
        time_min: timeMin.toISOString(),
        time_max: timeMax.toISOString(),
        max_results: "100",
        connection_id: connectionId,
      });
      const result = await apiRequest<{
        meetings: CalendarMeetCandidate[];
        next_page_token: string | null;
      }>(
        `/api/v1/meeting-capture/google-meet/calendar-events?${query.toString()}`,
        token,
      );
      setCalendarMeetCandidates(result.meetings);
      setCalendarDiscoverySummary(
        `Found ${result.meetings.length} upcoming Google Meet meetings in the next 30 days.${result.next_page_token ? " More events are available on the next page." : ""}`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to discover upcoming Google Meet meetings.");
    } finally {
      setBusy(false);
    }
  };

  const enableAttendeeCapture = async (connectionId: string, spaceResourceName: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{
        subscription: CaptureSubscription;
        operation_pending: boolean;
      }>(
        "/api/v1/meeting-capture/google-meet/subscriptions",
        token,
        {
          method: "POST",
          body: JSON.stringify({
            connection_id: connectionId,
            space_resource_name: spaceResourceName,
          }),
        },
      );
      setNotice(
        result.operation_pending
          ? "Google Meet attendee subscription is being created."
          : "Attendee capture subscription is active for this meeting.",
      );
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Attendee capture is not provisioned for this account yet.",
      );
    } finally {
      setBusy(false);
    }
  };

  const syncCaptureSubscription = async (subscriptionId: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{ subscription: CaptureSubscription; operation_pending: boolean }>(
        `/api/v1/meeting-capture/google-meet/subscriptions/${encodeURIComponent(subscriptionId)}/sync`,
        token,
        { method: "POST" },
      );
      setNotice(
        result.operation_pending
          ? "Google is still creating the attendee subscription."
          : "Google Meet attendee subscription status refreshed.",
      );
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to refresh attendee subscription.");
    } finally {
      setBusy(false);
    }
  };


  const renewCaptureSubscription = async (subscriptionId: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(
        `/api/v1/meeting-capture/google-meet/subscriptions/${encodeURIComponent(subscriptionId)}/renew`,
        token,
        { method: "POST" },
      );
      setNotice("Google Meet attendee subscription renewed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to renew attendee subscription.");
    } finally {
      setBusy(false);
    }
  };

  const removeCaptureSubscription = async (subscriptionId: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(
        `/api/v1/meeting-capture/google-meet/subscriptions/${encodeURIComponent(subscriptionId)}`,
        token,
        { method: "DELETE" },
      );
      setNotice("Google Meet attendee subscription removed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove attendee subscription.");
    } finally {
      setBusy(false);
    }
  };

  const syncGoogleMeet = async (connectionId: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    setCaptureSyncSummary("");
    try {
      const timeMax = new Date();
      const timeMin = new Date(timeMax.getTime() - 30 * 24 * 60 * 60 * 1000);
      const query = new URLSearchParams({
        time_min: timeMin.toISOString(),
        time_max: timeMax.toISOString(),
        max_meetings: "100",
      });
      const result = await apiRequest<{
        meetings_processed: number;
        artifacts_discovered: number;
        transcripts_ingested: number;
        artifacts_skipped: number;
        semantic_index_meetings_queued: number;
        semantic_index_jobs_queued: number;
      }>(
        `/api/v1/meeting-capture/google-meet/connections/${encodeURIComponent(connectionId)}/sync?${query.toString()}`,
        token,
        { method: "POST" },
      );
      setCaptureSyncSummary(
        `Checked ${result.meetings_processed} meetings · found ${result.artifacts_discovered} transcripts · added ${result.transcripts_ingested} to MI · queued ${result.semantic_index_meetings_queued} meetings for Ask search · skipped ${result.artifacts_skipped}.`,
      );
      setNotice("Google Meet sync completed.");
      await load();
    } catch (cause) {
      const diagnostic = cause instanceof ApiRequestError
        ? `${cause.message} [${cause.code}${cause.requestId ? ` · request ${cause.requestId}` : ""}]`
        : cause instanceof Error ? cause.message : "Google Meet sync failed.";
      setError(diagnostic);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    const refreshOnReturn = () => { void load(); };
    window.addEventListener("focus", refreshOnReturn);
    return () => window.removeEventListener("focus", refreshOnReturn);
  }, [token, load]);

  const savePreferences = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const saved = await apiRequest<Preferences>(
        "/api/v1/notifications/preferences",
        token,
        { method: "PUT", body: JSON.stringify(preferences) },
      );
      setPreferences(saved);
      setNotice("Reminder preferences saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save preferences.");
    } finally {
      setBusy(false);
    }
  };

  const createWebhook = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !targetUrl.trim()) return;
    setBusy(true);
    setError("");
    setCreatedSecret("");
    try {
      const result = await apiRequest<{ subscription: Webhook; secret: string }>(
        "/api/v1/integrations/webhooks",
        token,
        {
          method: "POST",
          body: JSON.stringify({
            name,
            target_url: targetUrl.trim(),
            event_types: eventTypes.split(",").map((item) => item.trim()).filter(Boolean),
          }),
        },
      );
      setCreatedSecret(result.secret);
      setTargetUrl("");
      setNotice("Webhook created. Copy its signing secret now; it is shown only once.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create webhook.");
    } finally {
      setBusy(false);
    }
  };

  const deleteWebhook = async (id: string) => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest<void>(`/api/v1/integrations/webhooks/${encodeURIComponent(id)}`, token, {
        method: "DELETE",
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete webhook.");
    } finally {
      setBusy(false);
    }
  };

  const exportCalendar = async () => {
    if (!token) return;
    const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
    if (!base) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${base}/api/v1/calendar/ics`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Calendar export failed.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "meeting-intelligence.ics";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to export calendar.");
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) {
    return <main className="page-shell"><div className="panel"><LoaderCircle className="spin" /> Checking sign-in…</div></main>;
  }
  if (!session) {
    return (
      <main className="page-shell">
        <section className="panel">
          <h1>Integrations</h1>
          <p>Sign in to configure calendar exports, reminders and webhooks.</p>
          <Link className="secondary compact" href="/">Return to workspace and sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell">
      <header className="panel-heading">
        <div>
          <span className="panel-icon violet"><Link2 /></span>
          <div><h1>Integrations & Notifications</h1><p>Connect Meeting Intelligence to your existing workflow</p></div>
        </div>
        <Link className="secondary compact" href="/"><ArrowLeft size={15} /> Workspace</Link>
      </header>

      {error && <div className="notice recording-notice"><CircleAlert size={16} /> {error}</div>}
      {notice && <div className="notice"><ShieldCheck size={16} /> {notice}</div>}

      <section className="panel">
        <div className="panel-heading">
          <div><span className="panel-icon"><CalendarDays /></span><div><h2>Calendar export</h2><p>Export meeting events and open commitments as an ICS calendar file.</p></div></div>
          <button className="primary compact" onClick={() => void exportCalendar()} disabled={busy}><CalendarDays size={15} /> Export ICS</button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="panel-icon"><Save /></span><div><h2>Due-date reminders</h2><p>In-app reminders are generated every 15 minutes from confirmed commitments.</p></div></div></div>
        <form className="field-grid" onSubmit={savePreferences}>
          <div className="field">
            <label htmlFor="reminder-timezone">Timezone (IANA)</label>
            <input id="reminder-timezone" value={preferences.timezone} onChange={(event) => setPreferences({ ...preferences, timezone: event.target.value })} placeholder="Asia/Kolkata" />
          </div>
          <div className="field">
            <label htmlFor="reminder-lead-days">Remind before due date (days)</label>
            <input id="reminder-lead-days" value={preferences.reminder_lead_days.join(", ")} onChange={(event) => setPreferences({ ...preferences, reminder_lead_days: event.target.value.split(",").map((value) => Number(value.trim())).filter((value) => Number.isInteger(value)) })} />
            <small>Allowed values: 0, 1, 2, 3, 7. Overdue open commitments are reminded daily for up to 30 days.</small>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={preferences.reminders_enabled} onChange={(event) => setPreferences({ ...preferences, reminders_enabled: event.target.checked })} />
            Enable in-app reminders
          </label>
          <p className="muted">Web Push / FCM delivery is not active yet. Notifications appear in My Actions.</p>
          <button className="primary compact" type="submit" disabled={busy}><Save size={15} /> Save reminder settings</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="panel-icon"><Link2 /></span><div><h2>Signed webhooks</h2><p>Send signed workflow audit events to an HTTPS endpoint you control.</p></div></div></div>
        <form className="field-grid" onSubmit={createWebhook}>
          <div className="field"><label htmlFor="webhook-name">Name</label><input id="webhook-name" value={name} onChange={(event) => setName(event.target.value)} required /></div>
          <div className="field"><label htmlFor="webhook-url">HTTPS endpoint</label><input id="webhook-url" type="url" value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} placeholder="https://example.com/webhooks/meeting-intelligence" required /></div>
          <div className="field"><label htmlFor="webhook-events">Events (comma separated)</label><input id="webhook-events" value={eventTypes} onChange={(event) => setEventTypes(event.target.value)} /></div>
          <button className="primary compact" type="submit" disabled={busy || !targetUrl.startsWith("https://")}><Link2 size={15} /> Create webhook</button>
        </form>
        {createdSecret && (
          <div className="notice">
            <div><strong>Copy this signing secret now:</strong><code>{createdSecret}</code></div>
            <button className="secondary compact" onClick={() => void navigator.clipboard.writeText(createdSecret)}><Copy size={14} /> Copy</button>
          </div>
        )}
        <div className="recording-list">
          {(data?.webhooks || []).map((webhook) => (
            <article className="saved-answer-row" key={webhook.id}>
              <div className="recording-file-icon"><Link2 size={18} /></div>
              <div className="recording-details"><strong>{webhook.name}</strong><p>{webhook.target_url}</p><small>{webhook.event_types.join(", ")}</small></div>
              <button className="secondary compact" disabled={busy} onClick={() => void deleteWebhook(webhook.id)}><Trash2 size={14} /> Remove</button>
            </article>
          ))}
          {data?.webhooks.length === 0 && <div className="recordings-empty">No webhooks configured.</div>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="panel-icon"><ShieldCheck /></span><div><h2>Google Workspace</h2><p>Connect Gmail and Google Calendar for approval-bound follow-up delivery and event creation.</p></div></div>
          <button className="primary compact" onClick={() => void connectGoogleWorkspace()} disabled={busy}>
            <Link2 size={15} /> {data?.connections.some((connection) => ["gmail", "google_calendar"].includes(connection.provider) && connection.status === "connected") ? "Reconnect Google" : "Connect Google"}
          </button>
        </div>
        <p className="muted">Requested permissions support sending approved follow-up email, reading delivery metadata headers, synchronizing primary-calendar event details and creating approved calendar events. MI does not read email message bodies. Every external write still requires explicit approval. After Google consent, return to this tab; connection status refreshes automatically.</p>
        {data?.connections.some((connection) => ["gmail", "google_calendar"].includes(connection.provider) && connection.status === "connected") && (
          <div className="notice"><ShieldCheck size={16} /> Google Workspace connection active. Account: {String(data.connections.find((connection) => connection.provider === "gmail" && connection.status === "connected")?.external_account_id || data.connections.find((connection) => connection.provider === "google_calendar" && connection.status === "connected")?.external_account_id || "verified Google account")}.</div>
        )}
      </section>


      {data?.connections.some((connection) => connection.provider === "google_calendar" && connection.status === "connected") && (
        <section className="panel">
          <div className="panel-heading">
            <div><span className="panel-icon"><CalendarDays /></span><div><h2>Google Calendar sync</h2><p>Synchronize your primary-calendar events into Meeting Intelligence. Sync is read-only.</p></div></div>
            <button className="primary compact" onClick={() => void syncGoogleCalendar()} disabled={busy}>
              <CalendarDays size={15} /> {calendarSyncState?.has_pending_page ? "Continue sync" : "Sync now"}
            </button>
          </div>
          {calendarSyncState && (
            <p className="muted">
              Status: {calendarSyncState.status.replaceAll("_", " ")}
              {calendarSyncState.last_synced_at ? ` · Last synced ${new Date(calendarSyncState.last_synced_at).toLocaleString()}` : ""}
              {calendarSyncState.next_sync_at ? ` · Next scheduled ${new Date(calendarSyncState.next_sync_at).toLocaleString()}` : ""}
            </p>
          )}
          {calendarSyncState?.last_error && <div className="notice recording-notice">{calendarSyncState.last_error}</div>}
          {calendarSyncSummary && <div className="notice"><ShieldCheck size={16} /> {calendarSyncSummary}</div>}
          <div className="recording-list">
            {syncedCalendarEvents.slice(0, 20).map((event) => (
              <article className="saved-answer-row" key={event.provider_event_id}>
                <div className="recording-file-icon"><CalendarDays size={18} /></div>
                <div className="recording-details">
                  <strong>{event.summary || "Untitled event"}</strong>
                  <p>{event.start_value ? new Date(event.start_value).toLocaleString() : "Time not specified"}</p>
                  <small>{event.status.replaceAll("_", " ")}</small>
                  {event.etag && event.status !== "cancelled" && (
                    <div className="field-grid">
                      <input
                        aria-label={`New title for ${event.summary || "calendar event"}`}
                        value={calendarEventTitleDrafts[event.provider_event_id] || ""}
                        onChange={(inputEvent) => setCalendarEventTitleDrafts((current) => ({
                          ...current,
                          [event.provider_event_id]: inputEvent.target.value,
                        }))}
                        placeholder="Revised event title"
                      />
                      <div className="button-row">
                        <button
                          className="secondary compact"
                          disabled={busy || !(calendarEventTitleDrafts[event.provider_event_id] || "").trim()}
                          onClick={() => void proposeCalendarEventUpdate(event)}
                        >
                          Propose update
                        </button>
                        <button
                          className="secondary compact"
                          disabled={busy}
                          onClick={() => void proposeCalendarEventDeletion(event)}
                        >
                          Propose deletion
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {event.html_link && (
                  <a className="secondary compact" href={event.html_link} target="_blank" rel="noreferrer">Open in Google Calendar</a>
                )}
              </article>
            ))}
            {syncedCalendarEvents.length === 0 && (
              <div className="recordings-empty">No synchronized events yet. Run the first Calendar sync to import the recent event window.</div>
            )}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-heading">
          <div><span className="panel-icon"><CalendarDays /></span><div><h2>Meeting capture</h2><p>Import provider-generated meeting transcripts into your existing Meeting Intelligence workspace.</p></div></div>
          <button className="primary compact" onClick={() => void connectGoogleMeet()} disabled={busy || !captureProviders.some((provider) => provider.provider === "google_meet" && provider.readiness === "artifacts_available")}>
            <Link2 size={15} /> {captureProviders.some((provider) => provider.provider === "google_meet" && provider.readiness === "artifacts_available") ? (captureConnections.some((connection) => connection.provider === "google_meet" && connection.status === "connected") ? "Reconnect Google Meet" : "Connect Google Meet") : "Google Meet not configured"}
          </button>
        </div>
        <p className="muted">Google Meet uses a separate read-only permission grant. MI imports structured transcripts only; it does not join meetings, download recordings or enable live media capture.</p>
        {captureConnections
          .filter((connection, index, all) => {
            if (connection.provider !== "google_meet") return false;
            const email = String(connection.metadata?.email || connection.external_account_id).trim().toLowerCase();
            return all.findIndex((candidate) =>
              candidate.provider === "google_meet"
              && String(candidate.metadata?.email || candidate.external_account_id).trim().toLowerCase() === email,
            ) === index;
          })
          .map((connection) => {
            const email = String(connection.metadata?.email || connection.external_account_id).trim().toLowerCase();
            const accountConnections = captureConnections.filter((candidate) =>
              candidate.provider === "google_meet"
              && String(candidate.metadata?.email || candidate.external_account_id).trim().toLowerCase() === email,
            );
            // Prefer Google's stable subject ID for transcript sync; the email-keyed
            // legacy row may still carry the separate read-only Calendar grant.
            const syncConnection = accountConnections.find((candidate) =>
              candidate.external_account_id.trim().toLowerCase() !== email,
            ) || connection;
            const hasMeetScope = accountConnections.some((candidate) =>
              candidate.granted_scopes.includes("https://www.googleapis.com/auth/meetings.space.readonly"),
            );
            return (
              <article className="saved-answer-row" key={email}>
                <div className="recording-file-icon"><ShieldCheck size={18} /></div>
                <div className="recording-details">
                  <strong>Google Meet · {syncConnection.status}</strong>
                  <p>{String(syncConnection.metadata?.email || email)}</p>
                  <small>Granted scope: {hasMeetScope ? "Read-only conference and transcript access" : "Required Meet scope not detected"}</small>
                </div>
                <button className="secondary compact" onClick={() => void syncGoogleMeet(syncConnection.id)} disabled={busy || syncConnection.status !== "connected"}>Sync last 30 days</button>
              </article>
            );
          })}
        {captureSyncSummary && <div className="notice"><ShieldCheck size={16} /> {captureSyncSummary}</div>}

        {(() => {
          const connectedMeet = captureConnections.find(
            (connection) => connection.provider === "google_meet"
              && connection.status === "connected"
              && connection.granted_scopes.includes("https://www.googleapis.com/auth/calendar.events.readonly"),
          ) || captureConnections.find(
            (connection) => connection.provider === "google_meet" && connection.status === "connected",
          );
          const calendarConsent = connectedMeet?.granted_scopes.includes(
            "https://www.googleapis.com/auth/calendar.events.readonly",
          ) ?? false;
          return connectedMeet ? (
            <div className="field-grid">
              <div>
                <h3>Attendee meeting discovery</h3>
                <p className="muted">
                  Optional, separate read-only Calendar permission. MI reads primary-calendar event details
                  only to find Google Meet links; it cannot create, edit or delete calendar events.
                </p>
              </div>
              {!calendarConsent ? (
                <button
                  className="secondary compact"
                  onClick={() => void connectGoogleMeetCalendar()}
                  disabled={busy}
                >
                  <CalendarDays size={15} /> Grant read-only Calendar access
                </button>
              ) : (
                <button
                  className="secondary compact"
                  onClick={() => void discoverUpcomingGoogleMeet(connectedMeet.id)}
                  disabled={busy}
                >
                  <CalendarDays size={15} /> Find upcoming Meet meetings
                </button>
              )}
              {calendarDiscoverySummary && <div className="notice">{calendarDiscoverySummary}</div>}
              {calendarMeetCandidates.map((meeting) => {
                const existing = captureSubscriptions.find(
                  (subscription) => subscription.provider_resource_name === meeting.space_resource_name,
                );
                const start = meeting.start?.dateTime || meeting.start?.date || "Time not specified";
                return (
                  <article className="saved-answer-row" key={meeting.calendar_event_id || meeting.space_resource_name}>
                    <div className="recording-file-icon"><CalendarDays size={18} /></div>
                    <div className="recording-details">
                      <strong>{meeting.title}</strong>
                      <p>{start}</p>
                      <small>{existing ? `Attendee capture: ${existing.status.replaceAll("_", " ")}` : "Not subscribed yet"}</small>
                    </div>
                    {existing?.status === "pending" ? (
                      <button
                        className="secondary compact"
                        onClick={() => void syncCaptureSubscription(existing.id)}
                        disabled={busy}
                      >
                        Check status
                      </button>
                    ) : existing?.status === "active" ? (
                      <button
                        className="secondary compact"
                        onClick={() => void removeCaptureSubscription(existing.id)}
                        disabled={busy}
                      >
                        Remove capture
                      </button>
                    ) : existing?.status === "expired" || existing?.status === "revoked" || !existing ? (
                      <button
                        className="primary compact"
                        onClick={() => void enableAttendeeCapture(connectedMeet.id, meeting.space_resource_name)}
                        disabled={busy}
                      >
                        {existing ? "Re-enable attendee capture" : "Enable attendee capture"}
                      </button>
                    ) : (
                      <span className="job-state queued">{existing.status.replaceAll("_", " ")}</span>
                    )}
                  </article>
                );
              })}
              {captureSubscriptions.length > 0 && (
                <div className="recording-list">
                  <strong>Attendee subscriptions</strong>
                  {captureSubscriptions.map((subscription) => (
                    <article className="saved-answer-row" key={subscription.id}>
                      <div className="recording-file-icon"><ShieldCheck size={18} /></div>
                      <div className="recording-details">
                        <strong>{subscription.status.replaceAll("_", " ")}</strong>
                        <p>{subscription.provider_resource_name}</p>
                        <small>{subscription.expires_at ? `Expires ${new Date(subscription.expires_at).toLocaleString()}` : subscription.workspace_operation_name || "Awaiting provider confirmation"}</small>
                      </div>
                      {subscription.status === "pending" && (
                        <button className="secondary compact" onClick={() => void syncCaptureSubscription(subscription.id)} disabled={busy}>
                          Check status
                        </button>
                      )}
                      {subscription.status === "active" && (
                        <button className="secondary compact" onClick={() => void renewCaptureSubscription(subscription.id)} disabled={busy}>
                          Renew
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
              <p className="muted">
                Attendee subscriptions require a platform-provisioned event endpoint. If activation is not
                configured, MI will report that explicitly and will not silently start capture.
              </p>
            </div>
          ) : null;
        })()}
        <div className="recording-list">
          {captureProviders.map((provider) => (
            <article className="saved-answer-row" key={provider.provider}>
              <div className="recording-file-icon"><Link2 size={18} /></div>
              <div className="recording-details">
                <strong>{provider.display_name}</strong>
                <p>{provider.readiness.replaceAll("_", " ")} · {provider.available_artifacts.join(", ") || "No artifacts"}</p>
                <small>{provider.notes}</small>
              </div>
              <span className="job-state queued">{provider.provider === "google_meet" ? "Available with OAuth" : "Not enabled"}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="panel-icon"><ShieldCheck /></span><div><h2>Provider directory</h2><p>Additional provider adapters can be enabled as their OAuth and execution contracts are implemented.</p></div></div></div>
        <div className="recording-list">
          {(data?.providers || []).map((provider) => {
            const connected = data?.connections.some((connection) => connection.provider === provider.provider && connection.status === "connected");
            return (
              <article className="saved-answer-row" key={provider.provider}>
                <div className="recording-file-icon"><Link2 size={18} /></div>
                <div className="recording-details"><strong>{provider.provider.replaceAll("_", " ")}</strong><p>{provider.category} · {provider.mode}</p><small>{connected ? "Connected" : provider.status}</small></div>
                <span className={connected ? "job-state succeeded" : "job-state queued"}>{connected ? "Connected" : "Not connected"}</span>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
