"use client";
import { useState } from "react";
import type { LocationMapPoint, LocationMapView } from "@/lib/api";
import { button, formatMeters, muted } from "./shared";

const SIZE = 200;
const INSET = 20;
const SPAN = SIZE - INSET * 2;

function openStreetMapUrl(latitude: number, longitude: number): string {
  return "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude + "#map=16/" + latitude + "/" + longitude;
}

function describePoint(point: LocationMapPoint): string {
  const place = point.venue_label || point.latitude.toFixed(3) + ", " + point.longitude.toFixed(3);
  return point.boundary.toUpperCase() + ": " + place + " (" + point.precision + ")";
}

/**
 * In-record map. It draws a tile-free plot from the API's normalised positions, so viewing a meeting never
 * contacts a map provider. A real map is opened only after the user reads the disclosure and chooses to.
 */
export default function LocationMap({ view }: { view: LocationMapView }) {
  const [handoffOpen, setHandoffOpen] = useState(false);

  if (view.status === "consent_required") {
    return <p style={{ ...muted, margin: 0 }}>Location consent is off for this meeting, so no map is shown.</p>;
  }
  if (view.status === "no_location" || view.points.length === 0) {
    return (
      <div style={{ display: "grid", gap: 4 }}>
        <p style={{ ...muted, margin: 0 }}>No coordinates were saved for this meeting, so there is nothing to plot.</p>
        {view.labels.map((label, index) => <span key={index} style={muted}>{(label.boundary ?? "venue").toUpperCase()}: {label.venue_label}</span>)}
      </div>
    );
  }

  const barWidth = (view.scale_bar_fraction ?? 0) * SPAN;
  const start = view.points.find((point) => point.boundary === "start");
  const end = view.points.find((point) => point.boundary === "end");
  const summary = view.points.map(describePoint).join("; ")
    + (view.straight_line_distance_meters !== null ? ". Straight-line distance " + formatMeters(view.straight_line_distance_meters) : "");
  const px = (x: number) => INSET + x * SPAN;
  const py = (y: number) => INSET + y * SPAN;

  return (
    <figure style={{ margin: 0, display: "grid", gap: 8 }}>
      <svg viewBox={"0 0 " + SIZE + " " + SIZE} role="img" aria-label={"Location plot. " + summary} style={{ width: "100%", maxWidth: 320, border: "1px solid var(--border, #cbd5e1)", borderRadius: 12, background: "var(--background, #f8fafc)" }}>
        <rect x={INSET} y={INSET} width={SPAN} height={SPAN} fill="none" stroke="var(--border, #e2e8f0)" strokeDasharray="3 3" />
        <line x1={SIZE / 2} y1={INSET} x2={SIZE / 2} y2={SIZE - INSET} stroke="var(--border, #e2e8f0)" strokeWidth={0.5} />
        <line x1={INSET} y1={SIZE / 2} x2={SIZE - INSET} y2={SIZE / 2} stroke="var(--border, #e2e8f0)" strokeWidth={0.5} />
        {start && end && <line x1={px(start.x)} y1={py(start.y)} x2={px(end.x)} y2={py(end.y)} stroke="#64748b" strokeWidth={1.5} strokeDasharray="4 3" />}
        {view.points.map((point) => (
          <g key={point.boundary}>
            {point.uncertainty_fraction !== null && <circle cx={px(point.x)} cy={py(point.y)} r={Math.max(point.uncertainty_fraction * SPAN, 3)} fill="#1f4f91" fillOpacity={0.12} stroke="#1f4f91" strokeOpacity={0.4} strokeWidth={0.8} />}
            <circle cx={px(point.x)} cy={py(point.y)} r={5} fill={point.boundary === "start" ? "#1f4f91" : "#15803d"} />
            <text x={px(point.x)} y={py(point.y) - 9} fontSize={9} textAnchor="middle" fill="currentColor">{point.boundary === "start" ? "Start" : "End"}</text>
          </g>
        ))}
        <text x={SIZE - INSET} y={INSET - 6} fontSize={9} textAnchor="end" fill="currentColor">N ↑</text>
        <line x1={INSET} y1={SIZE - 8} x2={INSET + barWidth} y2={SIZE - 8} stroke="currentColor" strokeWidth={2} />
        <text x={INSET + barWidth + 4} y={SIZE - 5} fontSize={8} fill="currentColor">{formatMeters(view.scale_bar_meters ?? 0)}</text>
      </svg>
      <figcaption style={{ ...muted, display: "grid", gap: 2 }}>
        {view.points.map((point) => <span key={point.boundary}>{describePoint(point)}</span>)}
        {view.straight_line_distance_meters !== null && <span>Straight-line distance: {formatMeters(view.straight_line_distance_meters)}</span>}
        {view.points.some((point) => point.uncertainty_meters !== null) && <span>Shaded circles show the rounding uncertainty of approximate locations (about {view.points.find((point) => point.uncertainty_meters !== null)?.uncertainty_meters} m).</span>}
        <span>No basemap: nothing is loaded from a map provider to draw this plot.</span>
      </figcaption>
      {!handoffOpen
        ? <button type="button" style={button} onClick={() => setHandoffOpen(true)}>Open in a map app…</button>
        : (
          <div role="group" aria-label="Open in a map app" style={{ display: "grid", gap: 6 }}>
            <p style={{ margin: 0, fontSize: 13 }}>{view.handoff_disclosure}</p>
            {view.points.map((point) => (
              <a key={point.boundary} href={openStreetMapUrl(point.latitude, point.longitude)} target="_blank" rel="noreferrer noopener">Open {point.boundary} in OpenStreetMap</a>
            ))}
            <button type="button" style={button} onClick={() => setHandoffOpen(false)}>Cancel</button>
          </div>
        )}
    </figure>
  );
}
