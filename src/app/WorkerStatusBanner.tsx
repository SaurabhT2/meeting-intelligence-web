"use client";

import { useEffect, useState } from "react";

type WorkerStatus = "online" | "offline" | "unknown";

type WorkerHealth = {
  status: WorkerStatus;
  last_seen_at: string | null;
};

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");

const statusPresentation: Record<WorkerStatus, {
  background: string;
  color: string;
  label: string;
}> = {
  online: {
    background: "#EAF7F1",
    color: "#16724F",
    label: "Local GPU agent online",
  },
  offline: {
    background: "#FFF4E5",
    color: "#8A5A12",
    label: "Local GPU agent offline",
  },
  unknown: {
    background: "#F1F3F6",
    color: "#596579",
    label: "Local GPU agent status unavailable",
  },
};

function isWorkerHealth(value: unknown): value is WorkerHealth {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  return (
    (payload.status === "online" ||
      payload.status === "offline" ||
      payload.status === "unknown") &&
    (payload.last_seen_at === null || typeof payload.last_seen_at === "string")
  );
}

export default function WorkerStatusBanner() {
  const [worker, setWorker] = useState<WorkerHealth>({
    status: "unknown",
    last_seen_at: null,
  });

  useEffect(() => {
    if (!apiBase) return;

    let disposed = false;

    const refresh = async () => {
      try {
        const response = await fetch(`${apiBase}/health/worker`, {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Worker status request failed (${response.status})`);
        }

        const payload: unknown = await response.json();
        if (!isWorkerHealth(payload)) {
          throw new Error("Worker status response was invalid");
        }

        if (!disposed) setWorker(payload);
      } catch {
        if (!disposed) {
          setWorker({ status: "unknown", last_seen_at: null });
        }
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, []);

  if (!apiBase) return null;

  const presentation = statusPresentation[worker.status];
  const parsedLastSeen = worker.last_seen_at
    ? new Date(worker.last_seen_at)
    : null;
  const lastSeenLabel =
    parsedLastSeen && !Number.isNaN(parsedLastSeen.getTime())
      ? parsedLastSeen.toLocaleTimeString()
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="worker-status-banner"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: 32,
        padding: "7px 20px",
        background: presentation.background,
        color: presentation.color,
        fontSize: 12,
        fontWeight: 600,
        borderBottom: "1px solid rgba(24, 33, 47, 0.06)",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 7,
          height: 7,
          flex: "0 0 auto",
          borderRadius: "50%",
          background: "currentColor",
        }}
      />
      <span>{presentation.label}</span>
      {lastSeenLabel && worker.status !== "unknown" ? (
        <span style={{ marginLeft: "auto", fontWeight: 400, opacity: 0.8 }}>
          Last heartbeat: {lastSeenLabel}
        </span>
      ) : null}
    </div>
  );
}
