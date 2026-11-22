"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AudioLines, Check, ChevronRight, CircleAlert, Clock3, FileAudio, FileText, Headphones, LoaderCircle, LogOut, Mic2, Search, ShieldCheck, Sparkles, UploadCloud, Users } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { apiConfigured, apiRequest, type MeetingDetail, type MeetingNotes, type TranscriptionJob } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

type NotesResponse = { meeting_id: string; generated_by: string; notes: MeetingNotes };

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = new Set([
  "audio/mpeg", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/wav",
  "audio/x-wav", "audio/webm", "audio/ogg", "audio/flac", "audio/aac", "audio/3gpp",
]);
const AUDIO_TYPES_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg", mp4: "audio/mp4", m4a: "audio/m4a", wav: "audio/wav",
  webm: "audio/webm", ogg: "audio/ogg", flac: "audio/flac", aac: "audio/aac",
  "3gp": "audio/3gpp",
};

function resolveAudioContentType(file: File): string | null {
  const reportedType = file.type.trim().toLowerCase();
  if (ALLOWED_AUDIO_TYPES.has(reportedType)) return reportedType;
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  return AUDIO_TYPES_BY_EXTENSION[extension] || null;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("");
  const [job, setJob] = useState<TranscriptionJob | null>(null);
  const [meetingId, setMeetingId] = useState("");
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [notes, setNotes] = useState<MeetingNotes | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  const token = session?.access_token;

  const sendMagicLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(""); setAuthMessage("");
    const { error: authError } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (authError) setError(authError.message);
    else setAuthMessage("Check your inbox for a secure sign-in link.");
  };

  const loadMeeting = useCallback(async (id: string) => {
    if (!token || !id.trim()) return;
    setBusy(true); setError(""); setNotes(null);
    try {
      const result = await apiRequest<MeetingDetail>(`/api/v1/meetings/${encodeURIComponent(id.trim())}`, token);
      setMeeting(result);
      setMeetingId(result.meeting_id);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load meeting."); }
    finally { setBusy(false); }
  }, [token]);

  const uploadAudio = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !supabase || !file) return;
    if (file.size > MAX_AUDIO_BYTES) {
      setError("This Supabase Free workspace accepts audio files up to 50 MiB. Choose a smaller file.");
      return;
    }
    const contentType = resolveAudioContentType(file);
    if (!contentType) {
      setError("This audio format is not supported. Use MP3, MP4/M4A, WAV, WebM, OGG, FLAC, AAC or 3GP.");
      return;
    }
    const bucket = process.env.NEXT_PUBLIC_AUDIO_BUCKET;
    if (!bucket) { setError("Set NEXT_PUBLIC_AUDIO_BUCKET to the private audio bucket configured in the backend."); return; }
    setBusy(true); setError(""); setJob(null); setMeeting(null); setNotes(null);
    try {
      const upload = await apiRequest<{ job: TranscriptionJob; upload_token: string; object_path: string }>(
        "/api/v1/transcriptions/upload", token,
        { method: "POST", body: JSON.stringify({
          filename: file.name,
          content_type: contentType,
          source: "web_upload",
          language: language || null,
        }) },
      );
      setJob(upload.job);
      try {
        const { error: storageError } = await supabase.storage.from(bucket)
          .uploadToSignedUrl(upload.object_path, upload.upload_token, file, {
            contentType,
            cacheControl: "3600",
          });
        if (storageError) throw storageError;
      } catch (e) {
        if (e instanceof TypeError && /fetch/i.test(e.message)) {
          throw new Error(
            `Browser could not complete the transfer to Supabase Storage. Job ${upload.job.job_id} remains upload_pending. Check the browser network/CORS connection and retry.`,
          );
        }
        throw new Error(
          `Supabase Storage upload failed: ${e instanceof Error ? e.message : "Unknown storage error"}`,
        );
      }
      const completed = await apiRequest<TranscriptionJob>(
        `/api/v1/transcriptions/${encodeURIComponent(upload.job.job_id)}/complete-upload`, token,
        { method: "POST" },
      );
      setJob(completed);
    } catch (e) { setError(e instanceof Error ? e.message : "Audio upload failed."); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!token || !job || !["queued", "processing", "upload_pending"].includes(job.status)) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const updated = await apiRequest<TranscriptionJob>(`/api/v1/transcriptions/${encodeURIComponent(job.job_id)}`, token);
        if (!active) return;
        setJob(updated);
        if (updated.status === "succeeded" && updated.meeting_id) {
          const detail = await apiRequest<MeetingDetail>(`/api/v1/meetings/${updated.meeting_id}`, token);
          if (active) { setMeeting(detail); setMeetingId(detail.meeting_id); }
        }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Unable to refresh job."); }
    }, 4000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, job]);

  const generateNotes = async () => {
    if (!token || !meeting) return;
    setBusy(true); setError("");
    try {
      const result = await apiRequest<NotesResponse>(`/api/v1/meetings/${meeting.meeting_id}/notes`, token, {
        method: "POST", body: JSON.stringify({}),
      });
      setNotes(result.notes);
    } catch (e) { setError(e instanceof Error ? e.message : "Notes generation failed."); }
    finally { setBusy(false); }
  };

  const getNotes = async () => {
    if (!token || !meeting) return;
    setBusy(true); setError("");
    try {
      const result = await apiRequest<NotesResponse>(`/api/v1/meetings/${meeting.meeting_id}/notes`, token);
      setNotes(result.notes);
    } catch (e) { setError(e instanceof Error ? e.message : "No saved notes found."); }
    finally { setBusy(false); }
  };

  if (!session) return (
    <main className="auth-shell">
      <div className="auth-card">
        <div className="brand-mark"><AudioLines size={23} /></div>
        <p className="eyebrow">PRIVATE MEETING WORKSPACE</p>
        <h1>Every conversation,<br /><span>made useful.</span></h1>
        <p className="muted auth-copy">Transcribe, understand and follow through — with your own meeting intelligence workspace.</p>
        {!isSupabaseConfigured ? <div className="notice"><CircleAlert size={17} /> Add your Supabase URL and anon key to the web environment to enable sign-in.</div> : (
          <form onSubmit={sendMagicLink} className="auth-form">
            <label htmlFor="email">Work email</label>
            <input id="email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" />
            <button className="primary full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : "Email me a sign-in link"} <ChevronRight size={17} /></button>
          </form>
        )}
        {authMessage && <p className="success-text">{authMessage}</p>}
        {error && <p className="error-text">{error}</p>}
        <div className="auth-foot"><ShieldCheck size={15} /> Authenticated access · Private storage · Owner-scoped data</div>
      </div>
      <div className="auth-aside"><div className="orb orb-one" /><div className="orb orb-two" /><div className="aside-content"><span className="aside-kicker">FROM AUDIO TO ACTION</span><h2>Listen less.<br />Understand more.</h2><div className="feature-line"><Mic2 /> Accurate transcription</div><div className="feature-line"><Users /> Speaker-aware context</div><div className="feature-line"><Sparkles /> Decisions and action items</div></div></div>
    </main>
  );

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="side-brand"><div className="brand-mark small"><AudioLines size={19} /></div><span>whisper<span className="brand-dot">.</span></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <div className="nav-item active"><Activity size={17} /> Overview</div>
        <div className="nav-item"><FileText size={17} /> Meetings <span className="soon">ID lookup</span></div>
        <div className="nav-item"><Headphones size={17} /> Transcription</div>
        <div className="sidebar-bottom"><div className="secure-label"><ShieldCheck size={15} /> Private workspace</div><div className="user-row"><div className="avatar">{session.user.email?.[0]?.toUpperCase() || "U"}</div><div className="user-meta"><strong>{session.user.email}</strong><span>Personal account</span></div><button className="icon-button" aria-label="Sign out" onClick={() => supabase?.auth.signOut()}><LogOut size={16} /></button></div></div>
      </aside>
      <section className="main-panel">
        <header className="topbar"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Meeting intelligence</h1></div><div className="topbar-right"><span className="status-pill"><span /> Backend {apiConfigured ? "configured" : "not configured"}</span><div className="avatar">{session.user.email?.[0]?.toUpperCase() || "U"}</div></div></header>
        {!apiConfigured && <div className="notice wide"><CircleAlert size={17} /> Add NEXT_PUBLIC_API_BASE_URL to connect this workspace to your shared backend.</div>}
        {error && <div className="error-banner"><CircleAlert size={17} /> {error}<button onClick={() => setError("")}>Dismiss</button></div>}
        <div className="welcome-row"><div><h2>Good to see you.</h2><p className="muted">Bring a recording or open a meeting already synced from your Android device.</p></div><div className="date-chip"><Clock3 size={15} /> Your private workspace</div></div>
        <div className="stats-grid"><div className="stat-card"><div className="stat-icon"><FileAudio /></div><span>Audio workflow</span><strong>GPU-ready</strong><small>Private backend processing</small></div><div className="stat-card"><div className="stat-icon"><Users /></div><span>Speaker intelligence</span><strong>Enabled by config</strong><small>Anonymous speaker labels</small></div><div className="stat-card"><div className="stat-icon"><Sparkles /></div><span>Meeting notes</span><strong>On demand</strong><small>Summary, decisions, actions</small></div></div>
        <div className="content-grid">
          <section className="panel upload-panel"><div className="panel-heading"><div><span className="panel-icon"><UploadCloud /></span><div><h3>Transcribe a recording</h3><p>Upload audio for private server-side processing.</p></div></div><span className="step-label">01 / AUDIO</span></div>
            <form onSubmit={uploadAudio}><label className="dropzone"><input type="file" accept="audio/*,.mp3,.wav,.m4a,.mp4,.webm,.ogg,.flac" onChange={e => setFile(e.target.files?.[0] || null)} /><UploadCloud size={25} /><strong>{file ? file.name : "Choose an audio file"}</strong><span>{file ? `${(file.size / 1024 / 1024).toFixed(1)} MiB · Ready to upload` : "MP3, WAV, M4A and other supported formats · 50 MiB maximum"}</span></label>
              <div className="form-row"><div className="field"><label htmlFor="language">Language</label><select id="language" value={language} onChange={e => setLanguage(e.target.value)}><option value="">Auto detect</option><option value="en">English</option><option value="hi">Hindi</option><option value="zh">Chinese</option><option value="ja">Japanese</option><option value="ko">Korean</option></select></div><div className="field"><label>Processing</label><div className="readonly-field"><Activity size={15} /> Shared GPU worker</div></div></div>
              <button className="primary" disabled={!file || busy || !apiConfigured}>{busy ? <><LoaderCircle className="spin" size={17} /> Working…</> : <><UploadCloud size={17} /> Upload and transcribe</>}</button>
            </form>
            {job && <div className="job-status"><div className="job-status-head"><span>Transcription job</span><span className={`job-state ${job.status}`}>{job.status.replace("_", " ")}</span></div><code>{job.job_id}</code>{job.error_code && <p className="error-text">{job.error_code}</p>}</div>}
          </section>
          <section className="panel lookup-panel"><div className="panel-heading"><div><span className="panel-icon violet"><Search /></span><div><h3>Open a meeting</h3><p>Retrieve a meeting synced from Android or a completed job.</p></div></div><span className="step-label">02 / REVIEW</span></div>
            <form onSubmit={e => { e.preventDefault(); void loadMeeting(meetingId); }}><div className="field"><label htmlFor="meeting-id">Meeting ID</label><input id="meeting-id" value={meetingId} onChange={e => setMeetingId(e.target.value)} placeholder="Paste meeting UUID" /></div><button className="secondary" disabled={!meetingId.trim() || busy || !apiConfigured}><Search size={16} /> Find meeting</button></form>
            {meeting && <div className="meeting-preview"><div className="meeting-title"><Check size={16} /> {meeting.title}</div><p>{meeting.transcript?.slice(0, 180) || "No transcript text returned."}{(meeting.transcript?.length || 0) > 180 ? "…" : ""}</p><div className="meeting-meta">{meeting.source} · {meeting.segments.length} segments · {meeting.speakers.length} speakers</div><div className="action-row"><button className="secondary compact" onClick={getNotes} disabled={busy}><FileText size={15} /> Load notes</button><button className="primary compact" onClick={generateNotes} disabled={busy}><Sparkles size={15} /> Generate notes</button></div></div>}
          </section>
        </div>
        {meeting && <section className="panel transcript-panel"><div className="panel-heading"><div><span className="panel-icon"><FileText /></span><div><h3>{meeting.title}</h3><p>Transcript and generated intelligence</p></div></div><span className="step-label">MEETING DETAIL</span></div><div className="transcript-text">{meeting.transcript || "Transcript unavailable."}</div></section>}
        {notes && <section className="panel notes-panel"><div className="panel-heading"><div><span className="panel-icon violet"><Sparkles /></span><div><h3>{notes.title || "Meeting notes"}</h3><p>AI-generated meeting intelligence</p></div></div><span className="step-label">MEETING NOTES</span></div><h4>Executive summary</h4><p className="notes-summary">{notes.executive_summary}</p><div className="notes-columns"><div><h4>Key points</h4><ul>{notes.key_points.map((item, i) => <li key={i}>{item.text}</li>)}</ul></div><div><h4>Decisions</h4><ul>{notes.decisions.map((item, i) => <li key={i}>{item.text}</li>)}</ul></div><div><h4>Action items</h4><ul>{notes.action_items.map((item, i) => <li key={i}>{item.task}{item.owner ? ` — ${item.owner}` : ""}</li>)}</ul></div><div><h4>Open questions</h4><ul>{notes.open_questions.map((item, i) => <li key={i}>{item.text}</li>)}</ul></div></div></section>}
        <footer className="footer"><span>WHISPER MEETING INTELLIGENCE</span><span>Private by design · Your data stays in your workspace</span></footer>
      </section>
    </main>
  );
}
