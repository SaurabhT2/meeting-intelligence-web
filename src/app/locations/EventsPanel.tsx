"use client";
import { useCallback, useEffect, useState } from "react";
import type { LocationEvent, LocationEventBriefing, LocationEventKind } from "@/lib/api";
import { button, errorMessage, field, muted, panel, primary, type LocationRequest } from "./shared";

type Props = {
  request: LocationRequest;
  enabled: boolean;
  meetingId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setStatus: (status: string) => void;
};

function browserTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

function formatTime(value: string | null, timeZone: string): string {
  if (!value) return "time unknown";
  try { return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone }); } catch { return value; }
}

/** Conference / offsite mode: group meetings into a named multi-day event and read a per-day briefing. */
export default function EventsPanel({ request, enabled, meetingId, busy, setBusy, setStatus }: Props) {
  const [events, setEvents] = useState<LocationEvent[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [briefing, setBriefing] = useState<LocationEventBriefing | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LocationEventKind>("conference");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [timezone, setTimezone] = useState(browserTimeZone);
  const [venueLabel, setVenueLabel] = useState("");

  const refresh = useCallback(async () => {
    setEvents(await request<LocationEvent[]>("/api/v1/locations/events"));
  }, [request]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void request<LocationEvent[]>("/api/v1/locations/events")
      .then((rows) => { if (active) setEvents(rows); })
      .catch((error: unknown) => { if (active) setStatus(errorMessage(error, "Unable to load events.")); });
    return () => { active = false; };
  }, [enabled, request, setStatus]);

  const visibleEvents = enabled ? events : [];
  const selected = visibleEvents.find((item) => item.id === selectedId) ?? null;

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try { await action(); } catch (error) { setStatus(errorMessage(error, failure)); } finally { setBusy(false); }
  }

  const loadBriefing = useCallback(async (eventId: string) => {
    setBriefing(await request<LocationEventBriefing>("/api/v1/locations/events/" + encodeURIComponent(eventId) + "/briefing"));
  }, [request]);

  const createEvent = () => run(async () => {
    const created = await request<LocationEvent>("/api/v1/locations/events", {
      method: "POST",
      body: JSON.stringify({ name: name.trim(), kind, starts_on: startsOn, ends_on: endsOn || startsOn, timezone: timezone.trim() || "UTC", venue_label: venueLabel.trim() || null }),
    });
    setName(""); setVenueLabel("");
    await refresh();
    setSelectedId(created.id); setBriefing(null);
    setStatus("Event created. Attach meetings to it to build the briefing.");
  }, "Unable to create event.");

  const attach = () => run(async () => {
    if (!selected || !meetingId.trim()) return;
    await request("/api/v1/locations/events/" + encodeURIComponent(selected.id) + "/meetings/" + encodeURIComponent(meetingId.trim()), { method: "PUT" });
    await refresh();
    await loadBriefing(selected.id);
    setStatus("Meeting attached to " + selected.name + ". A meeting belongs to one event, so this moved it if it was in another.");
  }, "Unable to attach meeting.");

  const detach = () => run(async () => {
    if (!selected || !meetingId.trim()) return;
    await request("/api/v1/locations/events/" + encodeURIComponent(selected.id) + "/meetings/" + encodeURIComponent(meetingId.trim()), { method: "DELETE" });
    await refresh();
    await loadBriefing(selected.id);
    setStatus("Meeting removed from the event. The meeting itself was not changed.");
  }, "This meeting is not attached to the selected event.");

  const showBriefing = () => run(async () => {
    if (!selected) return;
    await loadBriefing(selected.id);
    setStatus("Loaded the event briefing. Only meetings you attached are included.");
  }, "Unable to load the event briefing.");

  const removeEvent = () => run(async () => {
    if (!selected || !window.confirm("Delete the event \"" + selected.name + "\"? Its meetings, transcripts and recordings are kept.")) return;
    await request("/api/v1/locations/events/" + encodeURIComponent(selected.id), { method: "DELETE" });
    setEvents((current) => current.filter((item) => item.id !== selected.id));
    setSelectedId(""); setBriefing(null);
    await refresh();
    setStatus("Event deleted. Meetings were not affected.");
  }, "Unable to delete event.");

  const canCreate = enabled && !busy && name.trim().length > 0 && startsOn.length > 0;

  return (
    <section style={panel}>
      <h2 style={{ margin: 0 }}>Conference and offsite mode</h2>
      <p style={{ ...muted, margin: 0 }}>Group meetings from a multi-day conference or offsite. Grouping is explicit: only meetings you attach are included, and nothing is guessed from dates or places.</p>
      {!enabled && <p style={{ ...muted, margin: 0 }}>Turn on location tagging to use events.</p>}
      {enabled && (
        <>
          <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
            <input style={field} value={name} onChange={(event) => setName(event.target.value)} maxLength={200} placeholder="Event name" aria-label="Event name" />
            <select style={field} value={kind} onChange={(event) => setKind(event.target.value as LocationEventKind)} aria-label="Event type"><option value="conference">Conference</option><option value="offsite">Offsite</option></select>
            <input style={field} type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} aria-label="First day" />
            <input style={field} type="date" value={endsOn} min={startsOn || undefined} onChange={(event) => setEndsOn(event.target.value)} aria-label="Last day (optional)" />
            <input style={field} value={timezone} onChange={(event) => setTimezone(event.target.value)} maxLength={64} placeholder="Time zone, for example Asia/Kolkata" aria-label="Time zone" />
            <input style={field} value={venueLabel} onChange={(event) => setVenueLabel(event.target.value)} maxLength={500} placeholder="Venue (optional)" aria-label="Event venue" />
          </div>
          <div><button style={primary} disabled={!canCreate} onClick={() => void createEvent()}>Create event</button></div>

          <select style={field} value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setBriefing(null); }} aria-label="Event">
            <option value="">{visibleEvents.length ? "Choose an event" : "No events yet"}</option>
            {visibleEvents.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.kind} · {item.starts_on}{item.ends_on !== item.starts_on ? " to " + item.ends_on : ""} · {item.meeting_count} meeting{item.meeting_count === 1 ? "" : "s"}</option>)}
          </select>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={button} disabled={!selected || !meetingId.trim() || busy} onClick={() => void attach()}>Attach loaded meeting</button>
            <button style={button} disabled={!selected || !meetingId.trim() || busy} onClick={() => void detach()}>Remove loaded meeting</button>
            <button style={button} disabled={!selected || busy} onClick={() => void showBriefing()}>Show briefing</button>
            <button style={{ ...button, color: "#b91c1c" }} disabled={!selected || busy} onClick={() => void removeEvent()}>Delete event</button>
          </div>
        </>
      )}

      {enabled && briefing && (
        <div style={{ display: "grid", gap: 10 }}>
          <strong>{briefing.event.name} · {briefing.meeting_count} meeting{briefing.meeting_count === 1 ? "" : "s"} · {briefing.event.timezone}</strong>
          {briefing.venues.length > 0 && <div style={muted}>Venues: {briefing.venues.join(", ")}</div>}
          {briefing.days.map((day) => (
            <div key={day.date} style={{ borderTop: "1px solid var(--border, #e2e8f0)", paddingTop: 8 }}>
              <strong>{day.date}</strong>{day.outside_event_window && <span style={muted}> · outside the event dates</span>}
              {day.meetings.length === 0 && <div style={muted}>No meetings attached for this day.</div>}
              {day.meetings.map((meeting) => (
                <div key={meeting.meeting_id} style={{ fontSize: 14 }}>
                  {formatTime(meeting.started_at, briefing.event.timezone)} · {meeting.title || "Untitled meeting"}
                  {meeting.snapshots.filter((snapshot) => snapshot.venue_label).map((snapshot) => <span key={snapshot.boundary} style={muted}> · {snapshot.venue_label}</span>)}
                </div>
              ))}
            </div>
          ))}
          {briefing.undated_meetings.length > 0 && <div style={muted}>Without a start time: {briefing.undated_meetings.map((meeting) => meeting.title || "Untitled meeting").join(", ")}</div>}
          {briefing.linked_entities.length > 0 && <div style={muted}>Linked accounts and projects: {briefing.linked_entities.map((entity) => (entity.name || "Unnamed") + " (" + entity.meeting_count + ")").join(", ")}</div>}
          <div style={{ ...muted, fontSize: 12 }}>{briefing.inference_policy}</div>
        </div>
      )}
    </section>
  );
}
