import type { CSSProperties } from "react";

export const panel: CSSProperties = { border: "1px solid var(--border, #d8dee8)", borderRadius: 14, padding: 18, background: "var(--panel, #fff)", display: "grid", gap: 12 };
export const field: CSSProperties = { width: "100%", minWidth: 0, border: "1px solid var(--border, #cbd5e1)", borderRadius: 9, padding: "10px 12px", background: "var(--background, #fff)", color: "inherit" };
export const button: CSSProperties = { border: "1px solid var(--border, #cbd5e1)", borderRadius: 9, padding: "9px 12px", fontWeight: 600, cursor: "pointer", background: "var(--panel, #fff)", color: "inherit" };
export const primary: CSSProperties = { ...button, background: "#1f4f91", borderColor: "#1f4f91", color: "#fff" };
export const muted: CSSProperties = { color: "var(--muted, #64748b)", fontSize: 13 };

/** Authenticated API call bound to the current session; throws when signed out. */
export type LocationRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

export function formatMeters(meters: number): string {
  return meters < 1000 ? Math.round(meters) + " m" : (meters / 1000).toFixed(1) + " km";
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Same wording the API returns with each map view; used where only a search row (no map view) is shown. */
export const MAP_HANDOFF_DISCLOSURE = "Opening a map app or website sends these coordinates to that service. Nothing is sent unless you choose to open it.";

/** Opens OpenStreetMap only after the user confirms they understand the coordinates will be shared. */
export function openMapAfterConfirm(latitude: number, longitude: number): void {
  if (!window.confirm(MAP_HANDOFF_DISCLOSURE + "\n\nOpen the map now?")) return;
  const url = "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude + "#map=16/" + latitude + "/" + longitude;
  window.open(url, "_blank", "noopener,noreferrer");
}
