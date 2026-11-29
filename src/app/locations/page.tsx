"use client";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { apiRequest, type LocationMeeting, type MemoryEntity, type LocationPreferences, type LocationSearchResult, type LocationSnapshot, type LocationTravelEvent, type MeetingLocationConsent } from "@/lib/api";
import { supabase } from "@/lib/supabase";

const panel: CSSProperties = { border: "1px solid var(--border, #d8dee8)", borderRadius: 14, padding: 18, background: "var(--panel, #fff)", display: "grid", gap: 12 };
const field: CSSProperties = { width: "100%", minWidth: 0, border: "1px solid var(--border, #cbd5e1)", borderRadius: 9, padding: "10px 12px", background: "var(--background, #fff)", color: "inherit" };
const button: CSSProperties = { border: "1px solid var(--border, #cbd5e1)", borderRadius: 9, padding: "9px 12px", fontWeight: 600, cursor: "pointer", background: "var(--panel, #fff)", color: "inherit" };
const primary: CSSProperties = { ...button, background: "#1f4f91", borderColor: "#1f4f91", color: "#fff" };

function getBrowserPosition(highAccuracy: boolean): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Location is not available in this browser.")); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (error) => reject(new Error(error.message || "Location permission was not granted.")),
      { enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: 12000 },
    );
  });
}

function mapUrl(latitude: number, longitude: number): string {
  return "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude + "#map=16/" + latitude + "/" + longitude;
}

export default function LocationsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [preferences, setPreferences] = useState<LocationPreferences | null>(null);
  const [meetingId, setMeetingId] = useState("");
  const [meetings, setMeetings] = useState<LocationMeeting[]>([]);
  const [consent, setConsent] = useState<MeetingLocationConsent | null>(null);
  const [venue, setVenue] = useState("");
  const [snapshots, setSnapshots] = useState<LocationSnapshot[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LocationSearchResult[]>([]);
  const [timeline, setTimeline] = useState<LocationTravelEvent[]>([]);
  const [entityId, setEntityId] = useState("");
  const [associationType, setAssociationType] = useState<"account" | "project">("account");
  const [entities, setEntities] = useState<MemoryEntity[]>([]);
  const [briefing, setBriefing] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState("Location is off by default. This page never requests location on load.");
  const [busy, setBusy] = useState(false);

  const request = useCallback(<T,>(path: string, init?: RequestInit) => {
    if (!session) throw new Error("Sign in to manage location intelligence.");
    return apiRequest<T>(path, session.access_token, init);
  }, [session]);

  const loadPreferences = useCallback(async () => {
    const value = await request<LocationPreferences>("/api/v1/locations/preferences");
    setPreferences(value);
  }, [request]);

  const loadMeeting = useCallback(async (id: string) => {
    const clean = id.trim();
    if (!clean) return;
    const encoded = encodeURIComponent(clean);
    const pair = await Promise.all([
      request<LocationSnapshot[]>("/api/v1/locations/meetings/" + encoded + "/snapshots"),
      request<MeetingLocationConsent | null>("/api/v1/locations/meetings/" + encoded + "/consent"),
    ]);
    setSnapshots(pair[0]);
    setConsent(pair[1]);
  }, [request]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    void loadPreferences().catch((error: unknown) => setStatus(error instanceof Error ? error.message : "Unable to load preferences."));
    void request<LocationMeeting[]>("/api/v1/locations/meetings?limit=100")
      .then(setMeetings)
      .catch((error: unknown) => setStatus(error instanceof Error ? error.message : "Unable to load meetings."));
  }, [session, loadPreferences, request]);

  useEffect(() => {
    if (!session) return;
    void request<LocationEntity[]>(
      "/api/v1/memory/entities?entity_type=" + associationType + "&limit=200",
    )
      .then(setEntities)
      .catch((error: unknown) => setStatus(error instanceof Error ? error.message : "Unable to load accounts and projects."));
  }, [session, associationType, request]);

  async function savePreferences(enabled: boolean, allowExact: boolean) {
    setBusy(true);
    try {
      const value = await request<LocationPreferences>("/api/v1/locations/preferences", {
        method: "PATCH", body: JSON.stringify({ enabled, allow_exact: allowExact }),
      });
      setPreferences(value);
      if (!enabled) { setConsent(null); setStatus("Global location disabled. Meeting consents were revoked; stored data was retained."); }
      else {
        if (!allowExact) setConsent((current) => current ? { ...current, allow_exact: false } : current);
        setStatus("Global location enabled. Each meeting still needs separate consent.");
      }
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to update preferences."); }
    finally { setBusy(false); }
  }

  async function saveMeetingConsent(enabled: boolean, allowExact: boolean) {
    if (!meetingId.trim()) return;
    setBusy(true);
    try {
      const value = await request<MeetingLocationConsent>(
        "/api/v1/locations/meetings/" + encodeURIComponent(meetingId.trim()) + "/consent",
        { method: "PUT", body: JSON.stringify({ enabled, allow_exact: allowExact }) },
      );
      setConsent(value);
      setStatus(enabled ? "Meeting location consent saved." : "Meeting consent revoked. Existing snapshots were retained.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to update meeting consent."); }
    finally { setBusy(false); }
  }

  async function captureSnapshot(boundary: "start" | "end", venueOnly = false) {
    if (!preferences?.enabled || !consent?.enabled || !meetingId.trim()) { setStatus("Enable global location and consent for this meeting first."); return; }
    if (venueOnly && !venue.trim()) { setStatus("Enter a venue label before saving a venue-only snapshot."); return; }
    setBusy(true);
    try {
      const exactRequested = preferences.allow_exact && consent.allow_exact;
      let point: { latitude: number; longitude: number; accuracy: number } | null = null;
      if (!venueOnly) {
        try { point = await getBrowserPosition(exactRequested); }
        catch (error) { if (!venue.trim()) throw error; }
      }
      let precision: "approximate" | "exact" = "approximate";
      let latitude: number | null = null;
      let longitude: number | null = null;
      if (point) {
        const actualExact = exactRequested && point.accuracy <= 100;
        precision = actualExact ? "exact" : "approximate";
        latitude = actualExact ? point.latitude : Math.round(point.latitude * 1000) / 1000;
        longitude = actualExact ? point.longitude : Math.round(point.longitude * 1000) / 1000;
      }
      const snapshot = await request<LocationSnapshot>(
        "/api/v1/locations/meetings/" + encodeURIComponent(meetingId.trim()) + "/snapshots",
        { method: "POST", body: JSON.stringify({
          boundary, precision, latitude, longitude, venue_label: venue.trim() || null,
          source: point ? "device_location" : "manual", idempotency_key: crypto.randomUUID(),
        }) },
      );
      setSnapshots((current) => [...current.filter((item) => item.boundary !== boundary), snapshot]);
      setStatus("Saved " + snapshot.precision + " " + boundary + " snapshot.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to save location snapshot."); }
    finally { setBusy(false); }
  }

  async function runSearch() {
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (entityId.trim()) params.set("entity_id", entityId.trim());
      const rows = await request<LocationSearchResult[]>("/api/v1/locations/search?" + params.toString());
      setResults(rows);
      setStatus("Location search returned " + rows.length + " results.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Location search failed."); }
    finally { setBusy(false); }
  }

  async function loadTimeline() {
    setBusy(true);
    try {
      const rows = await request<LocationTravelEvent[]>("/api/v1/locations/travel-timeline");
      setTimeline(rows);
      setStatus("Loaded " + rows.length + " timeline events. Distances are straight-line only.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to load timeline."); }
    finally { setBusy(false); }
  }

  async function associate(snapshotId: string) {
    if (!entityId.trim()) return;
    setBusy(true);
    try {
      await request("/api/v1/locations/snapshots/" + encodeURIComponent(snapshotId) + "/associations", {
        method: "POST", body: JSON.stringify({ entity_id: entityId.trim(), association_type: associationType }),
      });
      setStatus("Location explicitly associated with the selected " + associationType + ".");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to associate location."); }
    finally { setBusy(false); }
  }

  async function removeAssociation(snapshotId: string) {
    if (!entityId.trim()) return;
    setBusy(true);
    try {
      await request(
        "/api/v1/locations/snapshots/" + encodeURIComponent(snapshotId) + "/associations/" + encodeURIComponent(entityId.trim()),
        { method: "DELETE" },
      );
      setStatus("Location association removed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to remove association.");
    } finally {
      setBusy(false);
    }
  }

  async function removeAssociation(snapshotId: string) {
    if (!entityId.trim()) return;
    setBusy(true);
    try {
      await request(
        "/api/v1/locations/snapshots/" + encodeURIComponent(snapshotId) +
          "/associations/" + encodeURIComponent(entityId.trim()),
        { method: "DELETE" },
      );
      setStatus("Location association removed.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to remove association."); }
    finally { setBusy(false); }
  }

  async function loadBriefing() {
    if (!entityId.trim()) return;
    try {
      const value = await request<Record<string, unknown>>("/api/v1/locations/briefings/" + encodeURIComponent(entityId.trim()));
      setBriefing(value);
      setStatus("Loaded location context from explicitly associated meetings.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to load briefing."); }
  }

  async function exportData() {
    try {
      const value = await request<Record<string, unknown>>("/api/v1/locations/export");
      const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "meeting-location-export.json"; anchor.click();
      URL.revokeObjectURL(url);
      setStatus("Location export prepared.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to export location data."); }
  }

  async function deleteAll() {
    if (!window.confirm("Delete all location data? Meetings, transcripts, notes and audio will remain.")) return;
    setBusy(true);
    try {
      await request("/api/v1/locations", { method: "DELETE" });
      setPreferences(null); setConsent(null); setSnapshots([]); setResults([]); setTimeline([]); setBriefing(null);
      setStatus("All location data deleted. Meeting content and recordings were retained.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to delete location data."); }
    finally { setBusy(false); }
  }

  async function deleteMeetingLocationData() {
    if (!meetingId.trim() || !window.confirm("Delete this meeting&apos;s location data only?")) return;
    setBusy(true);
    try {
      await request("/api/v1/locations/meetings/" + encodeURIComponent(meetingId.trim()), { method: "DELETE" });
      setSnapshots([]); setConsent(null);
      setStatus("Meeting location data deleted. The meeting and recording were retained.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Unable to delete meeting location data."); }
    finally { setBusy(false); }
  }

  if (!session) return <main style={{ maxWidth: 760, margin: "48px auto", padding: 24 }}><h1>Contextual location intelligence</h1><p>Sign in to manage private meeting-location data.</p><Link href="/">Return to Meeting Intelligence</Link></main>;

  return (
    <main style={{ maxWidth: 1040, margin: "0 auto", padding: "32px 20px 64px", display: "grid", gap: 18 }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div><Link href="/" style={{ color: "inherit" }}>← Meeting Intelligence</Link><h1 style={{ fontSize: 30, margin: "12px 0 4px" }}>Contextual location</h1><p style={{ margin: 0, color: "var(--muted, #64748b)" }}>Optional meeting place context, search and travel timeline.</p></div>
        <span style={{ fontSize: 13, color: "var(--muted, #64748b)" }}>{session.user.email}</span>
      </header>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Privacy and consent</h2>
        <label><input type="checkbox" checked={preferences?.enabled ?? false} disabled={busy} onChange={(event) => void savePreferences(event.target.checked, false)} /> Enable location tagging (off by default)</label>
        <label style={{ opacity: preferences?.enabled ? 1 : 0.5 }}><input type="checkbox" checked={preferences?.allow_exact ?? false} disabled={busy || !preferences?.enabled} onChange={(event) => void savePreferences(true, event.target.checked)} /> Allow exact precision globally (separate opt-in)</label>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted, #64748b)" }}>No location permission is requested on page load. Browser location is requested only after an explicit snapshot action. No background tracking or geofencing.</p>
      </section>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Meeting location</h2>
        <select style={field} value={meetingId} onChange={(event) => { setMeetingId(event.target.value); setConsent(null); setSnapshots([]); }}><option value="">Choose an existing meeting</option>{meetings.map((meeting) => <option key={meeting.id} value={meeting.id}>{meeting.title || "Untitled meeting"} · {meeting.started_at || meeting.id}</option>)}</select>
        <input style={field} value={meetingId} onChange={(event) => { setMeetingId(event.target.value); setConsent(null); setSnapshots([]); }} placeholder="Or paste a meeting UUID" />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={button} disabled={!meetingId.trim() || busy} onClick={() => void loadMeeting(meetingId)}>Load meeting</button>
          <label><input type="checkbox" checked={consent?.enabled ?? false} disabled={!preferences?.enabled || !meetingId.trim() || busy} onChange={(event) => void saveMeetingConsent(event.target.checked, false)} /> I consent to location tagging for this meeting</label>
        </div>
        {preferences?.allow_exact && consent?.enabled && <label><input type="checkbox" checked={consent.allow_exact} disabled={busy} onChange={(event) => void saveMeetingConsent(true, event.target.checked)} /> Allow exact precision for this meeting</label>}
        <input style={field} value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="Optional venue label (manual entry)" />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={primary} disabled={!consent?.enabled || busy} onClick={() => void captureSnapshot("start")}>Capture start</button>
          <button style={primary} disabled={!consent?.enabled || busy} onClick={() => void captureSnapshot("end")}>Capture end</button>
          <button style={button} disabled={!consent?.enabled || busy || !venue.trim()} onClick={() => void captureSnapshot("start", true)}>Save venue only</button>
          <button style={button} disabled={!meetingId.trim() || busy} onClick={() => void deleteMeetingLocationData()}>Delete meeting location data</button>
        </div>
        {snapshots.map((item) => <article key={item.id} style={{ borderTop: "1px solid var(--border, #e2e8f0)", paddingTop: 10 }}>
          <strong>{item.boundary.toUpperCase()} · {item.precision}</strong><div style={{ fontSize: 13, color: "var(--muted, #64748b)" }}>{item.venue_label || item.captured_at} · {item.source}</div>
          {item.latitude !== null && item.longitude !== null && <a href={mapUrl(item.latitude, item.longitude)} target="_blank" rel="noreferrer">Open map</a>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <select style={field} value={associationType} onChange={(event) => { setAssociationType(event.target.value as "account" | "project"); setEntityId(""); }}><option value="account">Account</option><option value="project">Project</option></select>
            <select style={field} value={entityId} onChange={(event) => setEntityId(event.target.value)}>
              <option value="">Choose an {associationType}</option>
              {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.canonical_name}</option>)}
            </select>
            <input style={{ ...field, maxWidth: 360 }} value={entityId} onChange={(event) => setEntityId(event.target.value)} placeholder="Or paste an entity UUID" />
            <button style={button} disabled={!entityId.trim() || busy} onClick={() => void associate(item.id)}>Associate</button>
            <button style={button} disabled={!entityId.trim() || busy} onClick={() => void removeAssociation(item.id)}>Remove link</button>
            <button style={button} disabled={!entityId.trim() || busy} onClick={() => void removeAssociation(item.id)}>Unlink</button>
          </div>
        </article>)}
        {snapshots.length === 0 && <p style={{ color: "var(--muted, #64748b)", margin: 0 }}>No location snapshots loaded.</p>}
      </section>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Location search</h2>
        <div style={{ display: "flex", gap: 8 }}><input style={field} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search venue, meeting title, account or project" /><button style={primary} disabled={!preferences?.enabled || busy} onClick={() => void runSearch()}>Search</button></div>
        {results.map((item) => <div key={item.id} style={{ borderTop: "1px solid var(--border, #e2e8f0)", paddingTop: 8 }}><strong>{item.meeting_title || "Meeting"} · {item.venue_label || item.boundary}</strong><div style={{ fontSize: 13, color: "var(--muted, #64748b)" }}>{item.captured_at}{item.entity_name ? " · " + item.entity_name : ""}</div>{item.latitude !== null && item.longitude !== null && <a href={mapUrl(item.latitude, item.longitude)} target="_blank" rel="noreferrer">Open map</a>}</div>)}
      </section>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Location-aware briefing</h2>
        <select style={field} value={entityId} onChange={(event) => setEntityId(event.target.value)}>
          <option value="">Choose an {associationType} for briefing</option>
          {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.canonical_name}</option>)}
        </select>
        <input style={field} value={entityId} onChange={(event) => setEntityId(event.target.value)} placeholder="Or paste an entity UUID" />
        <button style={button} disabled={!preferences?.enabled || !entityId.trim() || busy} onClick={() => void loadBriefing()}>Load briefing context</button>
        {briefing && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }}>{JSON.stringify(briefing, null, 2)}</pre>}
      </section>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Travel timeline</h2><button style={button} disabled={!preferences?.enabled || busy} onClick={() => void loadTimeline()}>Load timeline</button>
        {timeline.map((item) => <div key={item.id} style={{ borderTop: "1px solid var(--border, #e2e8f0)", paddingTop: 8 }}><strong>{item.boundary.toUpperCase()} · {item.venue_label || item.captured_at}</strong><div style={{ color: "var(--muted, #64748b)", fontSize: 13 }}>{item.straight_line_distance_from_previous_meters == null ? "First captured point" : Math.round(item.straight_line_distance_from_previous_meters) + " m straight-line from previous point"}</div></div>)}
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted, #64748b)" }}>Distances are straight-line estimates, not driving or walking routes.</p>
      </section>

      <section style={panel}>
        <h2 style={{ margin: 0 }}>Export and deletion</h2><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button style={button} onClick={() => void exportData()}>Export location data</button><button style={{ ...button, color: "#b91c1c" }} disabled={busy} onClick={() => void deleteAll()}>Delete all location data</button></div>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted, #64748b)" }}>These actions affect only location preferences, consent, snapshots and associations. Meetings, transcripts, notes, decisions, commitments and audio remain.</p>
      </section>
      <p role="status" aria-live="polite" style={{ color: "var(--muted, #64748b)", fontSize: 13 }}>{status}</p>
    </main>
  );
}
