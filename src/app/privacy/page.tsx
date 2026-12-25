"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleAlert, Database, FileAudio, LockKeyhole, ShieldCheck, Workflow } from "lucide-react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";

import { apiConfigured, getFeatureFlags, getPrivacyRetention, savePrivacyRetention, exportAccountData, deleteAccount, type FeatureFlags, type PrivacyRetentionPreferences } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import styles from "./privacy.module.css";

const dataFlows = [
  {
    icon: FileAudio,
    title: "1. Capture and upload",
    body: "Audio is captured by the client and uploaded to the private meeting-audio bucket using a short-lived signed upload URL. The storage bucket is not public.",
  },
  {
    icon: LockKeyhole,
    title: "2. Transcription",
    body: "The Local Agent can run Faster-Whisper or whisper.cpp on the configured workstation. It receives jobs through the API and does not hold Supabase database credentials.",
  },
  {
    icon: Database,
    title: "3. Meeting intelligence",
    body: "Meeting metadata, transcripts, notes, commitments and retrieval indexes are stored in owner-scoped Supabase data stores. Database row-level security is part of the access boundary.",
  },
  {
    icon: Workflow,
    title: "4. Actions and notifications",
    body: "Workflow actions require an approval decision and create audit history. Notifications are owner-scoped; Android push delivery is optional and depends on configured Firebase credentials.",
  },
];

export default function PrivacyPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retention, setRetention] = useState<PrivacyRetentionPreferences>({
    audio_retention_days: 90,
    transcript_retention_days: 90,
    embedding_retention_days: 90,
    updated_at: null,
    enforcement_enabled: false,
  });
  const [retentionLoading, setRetentionLoading] = useState(false);
  const [retentionSaving, setRetentionSaving] = useState(false);
  const [retentionError, setRetentionError] = useState("");
  const [retentionSaved, setRetentionSaved] = useState(false);
  const [accountExporting, setAccountExporting] = useState(false);
  const [accountDeleting, setAccountDeleting] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [accountMessage, setAccountMessage] = useState("");
  const [accountError, setAccountError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setAuthReady(true);
      }
    }).catch(() => {
      if (active) setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
      setFlags(null);
      setRetentionSaved(false);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const token = session?.access_token ?? null;

  const load = useCallback(async () => {
    if (!token || !apiConfigured) return;
    setLoading(true);
    setError("");
    try {
      setFlags(await getFeatureFlags(token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Privacy configuration could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token || !apiConfigured) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [token, load]);

  useEffect(() => {
    if (!token || !apiConfigured) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setRetentionLoading(true);
      return getPrivacyRetention(token).then((value) => {
        if (active) setRetention(value);
      }).catch((cause) => {
        if (active) setRetentionError(cause instanceof Error ? cause.message : "Retention preferences could not be loaded.");
      }).finally(() => {
        if (active) setRetentionLoading(false);
      });
    });
    return () => { active = false; };
  }, [token]);

  const saveRetention = useCallback(async () => {
    if (!token || !apiConfigured) return;
    setRetentionSaving(true);
    setRetentionError("");
    setRetentionSaved(false);
    try {
      const saved = await savePrivacyRetention(token, {
        audio_retention_days: retention.audio_retention_days,
        transcript_retention_days: retention.transcript_retention_days,
        embedding_retention_days: retention.embedding_retention_days,
      });
      setRetention(saved);
      setRetentionSaved(true);
    } catch (cause) {
      setRetentionError(cause instanceof Error ? cause.message : "Retention preferences could not be saved.");
    } finally {
      setRetentionSaving(false);
    }
  }, [token, retention]);

  const downloadAccountExport = useCallback(async () => {
    if (!token || !apiConfigured) return;
    setAccountExporting(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const blob = await exportAccountData(token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "meeting-intelligence-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setAccountMessage("Export prepared. Download linked audio and photo files before their one-hour links expire.");
    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : "Account export could not be prepared.");
    } finally {
      setAccountExporting(false);
    }
  }, [token]);

  const permanentlyDeleteAccount = useCallback(async () => {
    if (!token || !supabase || !apiConfigured || deleteConfirmation !== "DELETE MY ACCOUNT") return;
    setAccountDeleting(true);
    setAccountError("");
    setAccountMessage("");
    try {
      await deleteAccount(token);
      await supabase.auth.signOut().catch(() => undefined);
      setSession(null);
      setAccountMessage("Account deletion completed.");
    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : "Account deletion could not be completed.");
    } finally {
      setAccountDeleting(false);
    }
  }, [token, deleteConfirmation]);

  if (!supabase) {
    return <main className={styles.page}><p>Supabase authentication is not configured in this Web environment.</p></main>;
  }

  if (!authReady) {
    return <main className={styles.page}><p>Loading privacy centre…</p></main>;
  }

  if (!session) {
    return (
      <main className={styles.page}>
        <Link className={styles.back} href="/"><ArrowLeft size={16} /> Back to workspace</Link>
        <section className={styles.panel}>
          <ShieldCheck size={28} />
          <h1>Privacy centre</h1>
          <p>Sign in to view the processing configuration for this workspace.</p>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <Link className={styles.back} href="/"><ArrowLeft size={16} /> Back to workspace</Link>
      <header className={styles.header}>
        <div className={styles.eyebrow}>WORKSPACE TRANSPARENCY</div>
        <h1>Privacy centre</h1>
        <p>How meeting data moves through the system, which safeguards are in place, and which controls still need completion.</p>
      </header>

      {error && <div className={styles.error}><CircleAlert size={16} /> {error}</div>}

      <section className={styles.panel}>
        <div className={styles.sectionHeading}>
          <div><h2>Current processing configuration</h2><p>Live feature flags from the API; these are configuration indicators, not proof of how a specific meeting was processed.</p></div>
          <button className={styles.refresh} type="button" onClick={() => void load()} disabled={loading || !apiConfigured}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <div className={styles.statusGrid}>
          <div className={styles.statusCard}>
            <span>Cloud inference</span>
            <strong className={flags?.cloud_inference ? styles.warning : styles.good}>
              {flags ? (flags.cloud_inference ? "Feature enabled" : "Disabled") : "Not loaded"}
            </strong>
            <small>Keep disabled until provider, data scope, region, retention and per-workflow consent are approved.</small>
          </div>
          <div className={styles.statusCard}>
            <span>Shared GPU transcription</span>
            <strong>{flags ? (flags.shared_gpu_transcription ? "Enabled" : "Disabled") : "Not loaded"}</strong>
            <small>Local workstation processing; actual availability depends on the worker heartbeat.</small>
          </div>
          <div className={styles.statusCard}>
            <span>Live transcription</span>
            <strong>{flags ? (flags.live_transcription ? "Enabled" : "Disabled") : "Not loaded"}</strong>
            <small>Client and server support does not replace device-level acceptance.</small>
          </div>
          <div className={styles.statusCard}>
            <span>Meeting assistant</span>
            <strong>{flags ? (flags.meeting_assistant ? "Enabled" : "Disabled") : "Not loaded"}</strong>
            <small>Responses are grounded in owner-scoped meeting data and configured model availability.</small>
          </div>
        </div>
        {!apiConfigured && <p className={styles.note}>The API base URL is not configured in this Web environment, so live feature flags are unavailable.</p>}
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}>
          <div><h2>Retention preferences</h2><p>Set independent retention windows for stored audio, transcripts and semantic embeddings.</p></div>
        </div>
        <div className={styles.retentionGrid}>
          {([
            ["audio_retention_days", "Audio recordings"],
            ["transcript_retention_days", "Transcripts"],
            ["embedding_retention_days", "Semantic embeddings"],
          ] as const).map(([key, label]) => (
            <label className={styles.retentionField} key={key}>
              <span>{label}</span>
              <select
                value={retention[key]}
                disabled={retentionLoading || retentionSaving}
                onChange={(event) => {
                  setRetention((current) => ({ ...current, [key]: Number(event.target.value) }));
                  setRetentionSaved(false);
                }}
              >
                {[30, 60, 90, 180, 365].map((days) => <option key={days} value={days}>{days} days</option>)}
              </select>
            </label>
          ))}
        </div>
        <p className={styles.note}>{retention.enforcement_enabled ? "Automated expiry is enabled and runs daily." : "Automated expiry is currently disabled in this deployment. Saved preferences will be enforced once the service operator enables expiry; when enabled, it runs daily."} Defaults: 90 days. Transcript retention also clears live transcript fragments and local inference request/result payloads; embedding expiry remains independent. Meeting metadata and the separate 365-day Executive Memory policy are not changed by these controls.</p>
        {retentionError && <div className={styles.error}><CircleAlert size={16} /> {retentionError}</div>}
        {retentionSaved && <p className={styles.success}>Retention preferences saved.</p>}
        <button className={styles.refresh} type="button" onClick={() => void saveRetention()} disabled={retentionLoading || retentionSaving || !apiConfigured}>
          {retentionLoading ? "Loading…" : retentionSaving ? "Saving…" : "Save retention preferences"}
        </button>
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}>
          <div><h2>Data flow</h2><p>System-level path from capture to governed action.</p></div>
        </div>
        <div className={styles.flowList}>
          {dataFlows.map((item) => {
            const Icon = item.icon;
            return (
              <article className={styles.flowItem} key={item.title}>
                <div className={styles.flowIcon}><Icon size={20} /></div>
                <div><h3>{item.title}</h3><p>{item.body}</p></div>
              </article>
            );
          })}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}>
          <div><h2>Export or delete account</h2><p>Download your owner-scoped data, or permanently remove your account and its stored data.</p></div>
        </div>
        <p className={styles.note}>The export contains structured records and one-hour signed download links for private audio and photo files. Download those files before the links expire. Account deletion removes the account, associated database records, Vault credentials and private Storage objects.</p>
        <button className={styles.refresh} type="button" onClick={() => void downloadAccountExport()} disabled={accountExporting || accountDeleting || !apiConfigured}>
          {accountExporting ? "Preparing export…" : "Download account export"}
        </button>
        <label className={styles.retentionField} style={{ marginTop: 18 }}>
          <span>Type DELETE MY ACCOUNT to confirm permanent deletion</span>
          <input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} disabled={accountDeleting} />
        </label>
        <button className={styles.refresh} type="button" onClick={() => void permanentlyDeleteAccount()} disabled={accountDeleting || accountExporting || deleteConfirmation !== "DELETE MY ACCOUNT" || !apiConfigured}>
          {accountDeleting ? "Deleting account…" : "Permanently delete account"}
        </button>
        {accountMessage && <p className={styles.success}>{accountMessage}</p>}
        {accountError && <div className={styles.error}><CircleAlert size={16} /> {accountError}</div>}
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}>
          <div><h2>Safeguards and remaining controls</h2><p>Implemented safeguards are separated from policies or acceptance gates that are still open.</p></div>
        </div>
        <div className={styles.controlList}>
          <div className={styles.controlRow}>
            <CheckCircle2 size={18} />
            <div><strong>Owner isolation and private audio storage</strong><p>Owner-scoped API access, row-level security and signed-URL-only audio access are covered by automated acceptance.</p></div>
          </div>
          <div className={styles.controlRow}>
            <CheckCircle2 size={18} />
            <div><strong>Approval and audit trail</strong><p>Workflow actions require approval; execution attempts and rollback events are retained in append-only audit history.</p></div>
          </div>
          <div className={styles.controlRow}>
            {retention.enforcement_enabled ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}
            <div><strong>Retention preferences are configurable</strong><p>{retention.enforcement_enabled ? "Audio, transcript and embedding expiry is enabled and runs daily." : "Preferences are saved, but automated expiry is currently disabled in this deployment. Once enabled, audio, transcript and embedding expiry runs daily."} Live transcript fragments and local inference payloads follow the transcript window.</p></div>
          </div>
          <div className={styles.controlRow}>
            <CircleAlert size={18} />
            <div><strong>Participant consent kit is incomplete</strong><p>Use the approved participant-consent process for recordings; the in-product consent kit and legal review are not yet complete.</p></div>
          </div>
          <div className={styles.controlRow}>
            <CheckCircle2 size={18} />
            <div><strong>Account-wide export and deletion controls</strong><p>Export includes owner-scoped records and private file links; deletion removes Storage objects, Vault credentials and the authenticated account.</p></div>
          </div>
          <div className={styles.controlRow}>
            <CircleAlert size={18} />
            <div><strong>External provider execution remains constrained</strong><p>Calendar, email, task and CRM provider OAuth and end-to-end execution are not complete. Do not infer that an integration is active from its presence in the interface.</p></div>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <Link href="/integrations">Review integrations</Link>
        <Link href="/">Return to workspace</Link>
      </footer>
    </main>
  );
}
