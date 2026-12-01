"use client";
import { useCallback, useEffect, useState } from "react";
import type { LocationSnapshot, LocationVenue, LocationVenueSuggestion } from "@/lib/api";
import { button, errorMessage, field, formatMeters, muted, panel, primary, type LocationRequest } from "./shared";

type Props = {
  request: LocationRequest;
  enabled: boolean;
  snapshots: LocationSnapshot[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setStatus: (status: string) => void;
  onSnapshotUpdated: (snapshot: LocationSnapshot) => void;
};

/** Saved venues and proximity suggestions. Suggestions only ever list the user's own venues and are applied by a click. */
export default function VenuePanel({ request, enabled, snapshots, busy, setBusy, setStatus, onSnapshotUpdated }: Props) {
  const [venues, setVenues] = useState<LocationVenue[]>([]);
  const [snapshotId, setSnapshotId] = useState("");
  const [name, setName] = useState("");
  const [suggestionState, setSuggestionState] = useState<{ snapshotId: string; rows: LocationVenueSuggestion[] } | null>(null);

  const located = snapshots.filter((item) => item.latitude !== null && item.longitude !== null);
  const selected = located.find((item) => item.id === snapshotId) ?? null;
  // Suggestions belong to the snapshot they were requested for; a different snapshot shows none.
  const suggestions = suggestionState && suggestionState.snapshotId === snapshotId ? suggestionState.rows : null;
  const visibleVenues = enabled ? venues : [];

  const refresh = useCallback(async () => {
    setVenues(await request<LocationVenue[]>("/api/v1/locations/venues"));
  }, [request]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void request<LocationVenue[]>("/api/v1/locations/venues")
      .then((rows) => { if (active) setVenues(rows); })
      .catch((error: unknown) => { if (active) setStatus(errorMessage(error, "Unable to load saved venues.")); });
    return () => { active = false; };
  }, [enabled, request, setStatus]);

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try { await action(); } catch (error) { setStatus(errorMessage(error, failure)); } finally { setBusy(false); }
  }

  const saveVenue = () => run(async () => {
    if (!selected || !name.trim()) return;
    await request<LocationVenue>("/api/v1/locations/venues", { method: "POST", body: JSON.stringify({ snapshot_id: selected.id, name: name.trim() }) });
    setName("");
    await refresh();
    setStatus("Venue saved at approximate precision (about 110 m).");
  }, "Unable to save venue.");

  const loadSuggestions = () => run(async () => {
    if (!selected) return;
    const rows = await request<LocationVenueSuggestion[]>("/api/v1/locations/snapshots/" + encodeURIComponent(selected.id) + "/venue-suggestions");
    setSuggestionState({ snapshotId: selected.id, rows });
    setStatus(rows.length ? "Found " + rows.length + " of your saved venues nearby. Nothing is applied until you choose one." : "No saved venue is near this snapshot.");
  }, "Unable to load venue suggestions.");

  const applyVenue = (venueId: string) => run(async () => {
    if (!selected) return;
    const updated = await request<LocationSnapshot>("/api/v1/locations/snapshots/" + encodeURIComponent(selected.id) + "/venue", { method: "PUT", body: JSON.stringify({ venue_id: venueId }) });
    onSnapshotUpdated(updated);
    setSuggestionState(null);
    setStatus("Venue applied to this snapshot.");
  }, "Unable to apply venue.");

  const deleteVenue = (venue: LocationVenue) => run(async () => {
    if (!window.confirm("Delete the saved venue \"" + venue.name + "\"? Labels already applied to snapshots stay as they are.")) return;
    await request("/api/v1/locations/venues/" + encodeURIComponent(venue.id), { method: "DELETE" });
    await refresh();
    setStatus("Venue deleted.");
  }, "Unable to delete venue.");

  return (
    <section style={panel}>
      <h2 style={{ margin: 0 }}>Saved venues</h2>
      <p style={{ ...muted, margin: 0 }}>Name a place once and reuse it. Matching uses only your own saved venues, never an outside lookup, and a suggestion is applied only when you choose it.</p>
      {!enabled && <p style={{ ...muted, margin: 0 }}>Turn on location tagging to use saved venues.</p>}
      {enabled && (
        <>
          <select style={field} value={snapshotId} onChange={(event) => setSnapshotId(event.target.value)} aria-label="Snapshot to name or match">
            <option value="">{located.length ? "Choose a loaded snapshot with coordinates" : "Load a meeting with a saved location first"}</option>
            {located.map((item) => <option key={item.id} value={item.id}>{item.boundary.toUpperCase()} · {item.precision}{item.venue_label ? " · " + item.venue_label : ""}</option>)}
          </select>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input style={{ ...field, flex: "1 1 220px" }} value={name} onChange={(event) => setName(event.target.value)} maxLength={200} placeholder="Venue name, for example Pune office" aria-label="Venue name" />
            <button style={primary} disabled={!selected || !name.trim() || busy} onClick={() => void saveVenue()}>Save as venue</button>
            <button style={button} disabled={!selected || busy} onClick={() => void loadSuggestions()}>Suggest from my venues</button>
          </div>
          {suggestions && suggestions.map((item) => (
            <div key={item.venue_id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong>{item.name}</strong><span style={muted}>{formatMeters(item.distance_meters)} away</span>
              <button style={button} disabled={busy} onClick={() => void applyVenue(item.venue_id)}>Use this venue</button>
            </div>
          ))}
          {visibleVenues.map((venue) => (
            <div key={venue.id} style={{ borderTop: "1px solid var(--border, #e2e8f0)", paddingTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong>{venue.name}</strong><span style={muted}>match radius {venue.radius_meters} m</span>
              <button style={{ ...button, color: "#b91c1c" }} disabled={busy} onClick={() => void deleteVenue(venue)}>Delete</button>
            </div>
          ))}
          {visibleVenues.length === 0 && <p style={{ ...muted, margin: 0 }}>No saved venues yet.</p>}
        </>
      )}
    </section>
  );
}
