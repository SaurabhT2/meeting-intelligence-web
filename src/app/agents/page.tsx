"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Bot, CircleAlert, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";

import { apiConfigured, apiRequest } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

type Agent = { name: string; description: string; autonomy: string };
type AgentResult = {
  agent: string;
  status: string;
  answer: string;
  citations: Array<{
    evidence_id: string;
    meeting_id: string | null;
    title: string;
    start_seconds: number | null;
    quote: string;
  }>;
  confidence: string;
  proposed_action: {
    workflow_action_id: string;
    approval_id: string;
    status: string;
    requires_approval: boolean;
    draft: string;
  } | null;
};

export default function AgentsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentName, setAgentName] = useState("briefing");
  const [question, setQuestion] = useState("Prepare a concise weekly briefing of priorities, open commitments and risks.");
  const [meetingId, setMeetingId] = useState("");
  const [entityId, setEntityId] = useState("");
  const [createProposal, setCreateProposal] = useState(false);
  const [result, setResult] = useState<AgentResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setAuthReady(true);
      }
    }).catch(() => { if (active) setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);

  const token = session?.access_token ?? null;

  useEffect(() => {
    if (!token || !apiConfigured) return;
    void apiRequest<Agent[]>("/api/v1/agents", token)
      .then(setAgents)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load agents."));
  }, [token]);

  const runAgent = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !question.trim()) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await apiRequest<AgentResult>(
        `/api/v1/agents/${encodeURIComponent(agentName)}/run`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            question: question.trim(),
            meeting_ids: meetingId.trim() ? [meetingId.trim()] : [],
            entity_id: entityId.trim() || null,
            create_proposal: createProposal,
            idempotency_key: createProposal ? crypto.randomUUID() : null,
          }),
        },
      );
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The agent could not complete this request.");
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) {
    return <main className="page-shell"><div className="panel"><LoaderCircle className="spin" /> Checking sign-in…</div></main>;
  }

  if (!session) {
    return (
      <main className="page-shell">
        <section className="panel">
          <h1>Meeting Intelligence Agents</h1>
          <p>Sign in to run agents over your own meeting and executive-memory records.</p>
          <Link className="secondary compact" href="/">Return to workspace and sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell">
      <header className="panel-heading">
        <div>
          <span className="panel-icon violet"><Bot /></span>
          <div>
            <h1>Specialist Agents</h1>
            <p>Grounded in your meeting evidence and executive memory</p>
          </div>
        </div>
        <Link className="secondary compact" href="/"><ArrowLeft size={15} /> Workspace</Link>
      </header>

      {!apiConfigured && <div className="notice"><CircleAlert size={16} /> Configure the API base URL to use agents.</div>}
      {!isSupabaseConfigured && <div className="notice"><CircleAlert size={16} /> Authentication is not configured.</div>}
      {error && <div className="notice recording-notice"><CircleAlert size={16} /> {error}</div>}

      <section className="panel">
        <form className="field-grid" onSubmit={runAgent}>
          <div className="field">
            <label htmlFor="agent-select">Agent</label>
            <select id="agent-select" value={agentName} onChange={(event) => setAgentName(event.target.value)}>
              {agents.map((agent) => (
                <option key={agent.name} value={agent.name}>
                  {agent.name.charAt(0).toUpperCase() + agent.name.slice(1)} Agent
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="agent-meeting">Optional source meeting ID</label>
            <input id="agent-meeting" value={meetingId} onChange={(event) => setMeetingId(event.target.value)} placeholder="UUID of a meeting" />
          </div>
          <div className="field">
            <label htmlFor="agent-entity">Optional account / project / person entity ID</label>
            <input id="agent-entity" value={entityId} onChange={(event) => setEntityId(event.target.value)} placeholder="Executive Memory entity UUID" />
          </div>
          <div className="field">
            <label htmlFor="agent-question">What should the agent do?</label>
            <textarea id="agent-question" rows={5} value={question} onChange={(event) => setQuestion(event.target.value)} required />
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={createProposal} onChange={(event) => setCreateProposal(event.target.checked)} />
            Create an approval-gated internal draft proposal
          </label>
          <p className="muted">
            Agents only use records you are authorised to access. Drafts are not sent and external systems are not changed.
          </p>
          <button className="primary" type="submit" disabled={busy || !question.trim() || !apiConfigured}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
            Run agent
          </button>
        </form>
      </section>

      {result && (
        <section className="panel">
          <div className="panel-heading">
            <div><span className="panel-icon violet"><Sparkles /></span><div><h2>{result.agent} agent result</h2><p>{result.status} · {result.confidence} confidence</p></div></div>
            {result.proposed_action && <span className="job-state queued">Approval required</span>}
          </div>
          <p>{result.answer}</p>
          {result.proposed_action && (
            <div className="notice">
              <ShieldCheck size={16} />
              Draft saved to My Actions for explicit approval. It has not been sent.
            </div>
          )}
          <h3>Evidence</h3>
          {result.citations.length === 0 ? (
            <p className="muted">No evidence citations were available.</p>
          ) : (
            <div className="recording-list">
              {result.citations.map((citation) => (
                <article className="saved-answer-row" key={citation.evidence_id}>
                  <div className="recording-file-icon"><ShieldCheck size={18} /></div>
                  <div className="recording-details">
                    <strong>{citation.title}</strong>
                    <p>{citation.quote}</p>
                    <small>{citation.meeting_id || "Executive memory"}{citation.start_seconds !== null ? ` · ${Math.floor(citation.start_seconds / 60)}:${String(Math.floor(citation.start_seconds % 60)).padStart(2, "0")}` : ""}</small>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
