"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CircleAlert, Clock3, History, LoaderCircle, RefreshCw, ShieldCheck, X } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { apiConfigured, apiRequest } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import styles from "./commitments.module.css";

type Commitment = {
  id: string; owner_id: string; meeting_id: string; text: string;
  assignee: string | null; due_date: string | null;
  status: "open" | "done" | "dropped"; evidence_start_seconds: number | null;
  carried_from: string | null; carried_to: string | null; review_state: "suggested" | "confirmed" | "rejected";
  closure_evidence: string | null; closed_by: string | null;
  created_at: string; updated_at: string; completed_at: string | null;
};
type CommitmentEvent = {
  id: string; action_item_id: string; event_type: string;
  from_action_item_id: string | null; to_action_item_id: string | null;
  from_meeting_id: string | null; to_meeting_id: string | null;
  actor_id: string | null; evidence: string | null; metadata: Record<string, unknown>; created_at: string;
};
type Filter = "all" | "suggested" | "confirmed" | "closed";
type MeetingChoice = { id: string; title: string; created_at: string };

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}
function dateLabel(value: string | null) {
  if (!value) return "No due date";
  return new Date(value + (value.length === 10 ? "T00:00:00" : "")).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function CommitmentsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [items, setItems] = useState<Commitment[]>([]);
  const [meetings, setMeetings] = useState<MeetingChoice[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [events, setEvents] = useState<Record<string, CommitmentEvent[]>>({});
  const [suggestionTarget, setSuggestionTarget] = useState("");
  const [carrySuggestions, setCarrySuggestions] = useState<Commitment[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [closeEvidence, setCloseEvidence] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setAuthReady(true); }
    }).catch(() => { if (active) setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setAuthReady(true);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  const token = session?.access_token;
  const ownerId = session?.user.id;

  useEffect(() => {
    if (!supabase || !ownerId) return;
    let active = true;
    void supabase.from("meetings").select("id,title,created_at")
      .eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(100)
      .then(({ data, error: meetingError }) => {
        if (!active) return;
        if (meetingError) { setError(meetingError.message); return; }
        setMeetings((data || []) as MeetingChoice[]);
      });
    return () => { active = false; };
  }, [ownerId]);
  const load = useCallback(async () => {
    if (!token) { setItems([]); return; }
    setLoading(true); setError("");
    try {
      const rows = await apiRequest<Commitment[]>("/api/v1/commitments?include_history=false&limit=200", token);
      setItems(rows);
    } catch (e) { setError(friendlyError(e)); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [token, load]);

  const loadSuggestions = useCallback(async () => {
    if (!token || !suggestionTarget) return;
    setSuggestionsLoading(true);
    try {
      const rows = await apiRequest<Commitment[]>(
        `/api/v1/commitments/carry-forward-suggestions?meeting_id=${encodeURIComponent(suggestionTarget)}&limit=50`,
        token,
      );
      setCarrySuggestions(rows);
    } catch (e) {
      setError(friendlyError(e));
      setCarrySuggestions([]);
    } finally {
      setSuggestionsLoading(false);
    }
  }, [token, suggestionTarget]);

  useEffect(() => {
    if (!token || !suggestionTarget) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadSuggestions();
    });
    return () => { active = false; };
  }, [token, suggestionTarget, loadSuggestions]);

  const visible = useMemo(() => items.filter((item) => {
    if (filter === "suggested") return item.review_state === "suggested";
    if (filter === "confirmed") return item.review_state === "confirmed" && item.status === "open";
    if (filter === "closed") return item.review_state === "rejected" || item.status === "done" || item.status === "dropped";
    return true;
  }), [items, filter]);

  const review = async (item: Commitment, review_state: "confirmed" | "rejected") => {
    if (!token) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const updated = await apiRequest<Commitment>(`/api/v1/commitments/${item.id}/review`, token, {
        method: "POST", body: JSON.stringify({ review_state }),
      });
      setItems((current) => current.map((row) => row.id === updated.id ? updated : row));
      setNotice(review_state === "confirmed" ? "Commitment confirmed." : "Suggestion rejected.");
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusyId(null); }
  };

  const close = async (item: Commitment) => {
    if (!token) return;
    const evidence = (closeEvidence[item.id] || "").trim();
    if (!evidence) { setError("Add closure evidence before completing a commitment."); return; }
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const updated = await apiRequest<Commitment>(`/api/v1/commitments/${item.id}/close`, token, {
        method: "POST", body: JSON.stringify({ closure_evidence: evidence }),
      });
      setItems((current) => current.map((row) => row.id === updated.id ? updated : row));
      setCloseEvidence((current) => ({ ...current, [item.id]: "" }));
      setNotice("Commitment closed with evidence.");
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusyId(null); }
  };

  const carrySuggestion = async (item: Commitment) => {
    if (!token || !suggestionTarget) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      await apiRequest<Commitment>(`/api/v1/commitments/${item.id}/carry-forward`, token, {
        method: "POST",
        body: JSON.stringify({ meeting_id: suggestionTarget, update_due_date: false }),
      });
      setNotice("Commitment carried forward to the selected meeting.");
      await Promise.all([load(), loadSuggestions()]);
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusyId(null); }
  };

  const toggleHistory = async (item: Commitment) => {
    if (!token) return;
    if (expandedId === item.id) { setExpandedId(null); return; }
    setExpandedId(item.id);
    if (events[item.id]) return;
    try {
      const rows = await apiRequest<CommitmentEvent[]>(`/api/v1/commitments/${item.id}/events`, token);
      setEvents((current) => ({ ...current, [item.id]: rows }));
    } catch (e) { setError(friendlyError(e)); }
  };

  if (!authReady) return <main className={styles.center}><LoaderCircle className={styles.spin} /> Checking your session…</main>;
  if (!session) return <main className={styles.center}><section className={styles.authCard}><ShieldCheck size={28} /><h1>Sign in to view your ledger</h1><p>Your commitments are private and tied to your Meeting Workspace account.</p>{!isSupabaseConfigured && <p className={styles.authWarning}>Supabase authentication is not configured in this environment.</p>}<Link href="/" className={styles.primaryLink}>Go to sign in</Link></section></main>;

  return <main className={styles.page}>
    <header className={styles.header}>
      <div><Link href="/" className={styles.back}><ArrowLeft size={15} /> Workspace</Link><p className={styles.eyebrow}>FOLLOW-THROUGH</p><h1>Commitment Ledger</h1><p className={styles.subtitle}>A durable record of ownership, due dates, carry-forward and closure evidence.</p></div>
      <button className={styles.refresh} onClick={() => void load()} disabled={loading}><RefreshCw size={15} className={loading ? styles.spin : ""} /> Refresh</button>
    </header>
    {!apiConfigured && <div className={styles.alert}>Backend API is not configured. Set NEXT_PUBLIC_API_BASE_URL to connect the ledger.</div>}
    {error && <div className={styles.error}><CircleAlert size={16} />{error}<button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
    {notice && <div className={styles.notice}><Check size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={15} /></button></div>}
    <section className={styles.summary}>
      <div><span>Total current commitments</span><strong>{items.length}</strong></div>
      <div><span>Awaiting review</span><strong>{items.filter((x) => x.review_state === "suggested").length}</strong></div>
      <div><span>Confirmed and open</span><strong>{items.filter((x) => x.review_state === "confirmed" && x.status === "open").length}</strong></div>
      <div><span>Closed</span><strong>{items.filter((x) => x.status === "done").length}</strong></div>
    </section>
    <section className={styles.suggestionPanel}>
      <div className={styles.suggestionHeader}>
        <div>
          <h2>Automatic carry-forward suggestions</h2>
          <p>Choose a meeting and the ledger will find confirmed, open commitments from your other meetings. Nothing moves until you approve it.</p>
        </div>
      </div>
      <label htmlFor="carry-forward-target">Prepare commitments for</label>
      <select id="carry-forward-target" value={suggestionTarget} onChange={(e) => { setCarrySuggestions([]); setSuggestionsLoading(false); setSuggestionTarget(e.target.value); }}>
        <option value="">Choose a meeting</option>
        {meetings.map((meeting) => <option key={meeting.id} value={meeting.id}>{meeting.title || "Untitled meeting"} · {new Date(meeting.created_at).toLocaleDateString()}</option>)}
      </select>
      {!suggestionTarget
        ? <p className={styles.suggestionHint}>Select a meeting to discover eligible commitments automatically.</p>
        : suggestionsLoading
          ? <p className={styles.suggestionHint}><LoaderCircle className={styles.spin} /> Finding eligible commitments…</p>
          : carrySuggestions.length === 0
            ? <p className={styles.suggestionHint}>No eligible open commitments were found for this meeting.</p>
            : <div className={styles.suggestionList}>
              {carrySuggestions.map((item) => <article className={styles.suggestionCard} key={item.id}>
                <div>
                  <h3>{item.text}</h3>
                  <p>{item.assignee ? `Owner: ${item.assignee} · ` : "Owner not assigned · "}{item.due_date ? `Due ${dateLabel(item.due_date)}` : "No due date"}</p>
                  <small>From meeting {item.meeting_id.slice(0, 8)}</small>
                </div>
                <button className={styles.secondary} disabled={busyId === item.id} onClick={() => void carrySuggestion(item)}>
                  <Clock3 size={15} /> Approve carry-forward
                </button>
              </article>)}
            </div>}
    </section>
    <nav className={styles.filters} aria-label="Filter commitments">
      {(["all", "suggested", "confirmed", "closed"] as Filter[]).map((value) => <button key={value} onClick={() => setFilter(value)} className={filter === value ? styles.selected : ""}>{value === "all" ? "All" : value === "suggested" ? "Needs review" : value === "confirmed" ? "Open" : "Closed"}</button>)}
    </nav>
    {loading && items.length === 0 ? <div className={styles.empty}><LoaderCircle className={styles.spin} /> Loading commitments…</div> :
      visible.length === 0 ? <div className={styles.empty}><Check size={24} /><strong>No commitments in this view</strong><span>Action items generated from meeting notes will appear here for review and follow-through.</span></div> :
      <section className={styles.list}>
        {visible.map((item) => <article className={styles.card} key={item.id}>
          <div className={styles.cardTop}>
            <div className={styles.cardMain}>
              <div className={styles.badges}><span className={item.review_state === "confirmed" ? styles.confirmed : item.review_state === "rejected" ? styles.rejected : styles.suggested}>{item.review_state === "suggested" ? "Needs review" : item.review_state}</span><span className={styles.status}>{item.status}</span></div>
              <h2>{item.text}</h2>
              <p className={styles.meta}>{item.assignee ? `Owner: ${item.assignee} · ` : "Owner not assigned · "}{item.due_date ? `Due ${dateLabel(item.due_date)}` : "No due date"}</p>
              <p className={styles.source}>Meeting <code>{item.meeting_id}</code>{item.carried_from ? " · Carried forward" : ""}</p>
            </div>
            <button className={styles.historyButton} onClick={() => void toggleHistory(item)}><History size={15} /> {expandedId === item.id ? "Hide history" : "History"}</button>
          </div>
          {item.review_state === "suggested" && <div className={styles.actions}><button className={styles.confirm} disabled={busyId === item.id} onClick={() => void review(item, "confirmed")}><Check size={15} /> Confirm</button><button className={styles.reject} disabled={busyId === item.id} onClick={() => void review(item, "rejected")}><X size={15} /> Reject</button></div>}
          {item.review_state === "confirmed" && item.status === "open" && <div className={styles.management}>
            <div className={styles.actionBlock}><label htmlFor={`close-${item.id}`}>Closure evidence</label><textarea id={`close-${item.id}`} rows={2} value={closeEvidence[item.id] || ""} onChange={(e) => setCloseEvidence((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="What evidence demonstrates completion?" /><button className={styles.confirm} disabled={busyId === item.id || !(closeEvidence[item.id] || "").trim()} onClick={() => void close(item)}><Check size={15} /> Close commitment</button></div>
          </div>}
          {item.closure_evidence && <p className={styles.closure}><strong>Closure evidence:</strong> {item.closure_evidence}</p>}
          {expandedId === item.id && <div className={styles.timeline}><strong>Lifecycle history</strong>{!events[item.id] ? <span>Loading history…</span> : events[item.id].length === 0 ? <span>No events recorded.</span> : events[item.id].map((event) => <div className={styles.event} key={event.id}><span>{event.event_type.replaceAll("_", " ")}</span><time>{new Date(event.created_at).toLocaleString()}</time>{event.evidence && <p>{event.evidence}</p>}</div>)}</div>}
          <div className={styles.cardFooter}><span>Updated {new Date(item.updated_at).toLocaleDateString()}</span><span className={styles.id}>ID · {item.id.slice(0, 8)}</span></div>
        </article>)}
      </section>}
    <footer className={styles.footer}><ShieldCheck size={15} /> Owner-scoped ledger · Every lifecycle change is recorded</footer>
  </main>;
}
