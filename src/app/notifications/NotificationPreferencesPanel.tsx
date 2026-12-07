"use client";

import { useEffect, useState } from "react";
import {
  getNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferencesUpdate,
} from "@/lib/api";

const LEAD_DAYS = [0, 1, 2, 3, 7] as const;

export default function NotificationPreferencesPanel({ accessToken }: { accessToken: string }) {
  const [preferences, setPreferences] = useState<NotificationPreferencesUpdate>({
    timezone: "UTC",
    reminders_enabled: true,
    push_enabled: false,
    reminder_lead_days: [1, 0],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    getNotificationPreferences(accessToken)
      .then((value) => {
        if (!active) return;
        setPreferences({
          timezone: value.timezone,
          reminders_enabled: value.reminders_enabled,
          push_enabled: value.push_enabled,
          reminder_lead_days: value.reminder_lead_days,
        });
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Notification preferences could not be loaded.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accessToken]);

  const toggleLeadDay = (day: number) => {
    setPreferences((current) => ({
      ...current,
      reminder_lead_days: current.reminder_lead_days.includes(day)
        ? current.reminder_lead_days.filter((value) => value !== day)
        : [...current.reminder_lead_days, day].sort((a, b) => b - a),
    }));
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await saveNotificationPreferences(accessToken, preferences);
      setPreferences({
        timezone: saved.timezone,
        reminders_enabled: saved.reminders_enabled,
        push_enabled: saved.push_enabled,
        reminder_lead_days: saved.reminder_lead_days,
      });
      setMessage("Reminder preferences saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Reminder preferences could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="saved-answer-row">
      <summary><strong>Reminder preferences</strong><span>Timezone, due-date reminders and lead times</span></summary>
      {loading ? <p>Loading preferences…</p> : (
        <div className="recording-details">
          <div className="field">
            <label htmlFor="notification-timezone">IANA time zone</label>
            <input
              id="notification-timezone"
              value={preferences.timezone}
              onChange={(event) => setPreferences((current) => ({ ...current, timezone: event.target.value }))}
              placeholder="Asia/Kolkata"
              maxLength={64}
            />
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={preferences.reminders_enabled}
              onChange={(event) => setPreferences((current) => ({ ...current, reminders_enabled: event.target.checked }))}
            />
            Enable due-date reminders
          </label>
          <div className="field">
            <label>Remind me before a commitment is due</label>
            <div className="recording-actions">
              {LEAD_DAYS.map((day) => (
                <label className="checkbox-row" key={day}>
                  <input
                    type="checkbox"
                    checked={preferences.reminder_lead_days.includes(day)}
                    disabled={!preferences.reminders_enabled}
                    onChange={() => toggleLeadDay(day)}
                  />
                  {day === 0 ? "On due date" : `${day} day${day === 1 ? "" : "s"} before`}
                </label>
              ))}
            </div>
          </div>
          <p className="muted">Push delivery remains separately controlled by configured platform providers. These settings do not enable a paid service.</p>
          {error && <div className="notice recording-notice">{error}</div>}
          {message && <div className="notice">{message}</div>}
          <button className="primary compact" type="button" onClick={() => void save()} disabled={saving || loading || preferences.reminder_lead_days.length === 0}>
            {saving ? "Saving…" : "Save preferences"}
          </button>
        </div>
      )}
    </details>
  );
}
