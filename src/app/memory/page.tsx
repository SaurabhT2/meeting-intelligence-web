"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BrainCircuit, Check, CircleAlert, Clock3, Download, LoaderCircle, Network, Plus, RefreshCw, Scale, ShieldCheck, X } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { apiConfigured, apiRequest } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import styles from "./memory.module.css";

type Entity = {
  id: string; owner_id: string; entity_type: "person" | "account" | "project" | "topic";
  canonical_name: string; lifecycle_state: "active" | "archived"; attributes: Record<string, unknown>;
  created_at: string; updated_at: string;
};
type Observation = {
  id: string; entity_id: string | null; source_meeting_id: string; source_transcript_id: string | null;
  observation_type: string; content: string; evidence_start_seconds: number | null;
  confidence: number | null; extraction_model: string | null; review_state: "suggested" | "confirmed" | "corrected" | "rejected";
  created_at: string;
};
type Decision = {
  id: string; title: string; decision_text: string;
  status: "proposed" | "accepted" | "rejected" | "superseded" | "reversed" | "implemented";
  current_revision: number; entity_id: string | null; source_meeting_id: string | null;
  source_transcript_id: string | null; evidence_start_seconds: number | null; created_at: string; updated_at: string;
};
type TimelineEntry = {
  id: string; meeting_id: string; occurred_at: string | null; summary: string; created_at: string;
};
type Relationship = {
  id: string; source_entity_id: string; target_entity_id: string; relationship_type: string; provenance: string;
};
type DecisionLink = { id: string; newer_decision_id: string; superseded_decision_id: string; change_note: string; created_at: string };
type DecisionDashboard = {
  generated_at: string;
  stale_after_days: number;
  summary: {
    pending: number;
    stale: number;
    with_open_conflicts: number;
    oldest_age_days: number;
    by_age_bucket: Record<string, number>;
    by_entity: Record<string, number>;
    decided_last_30_days: { accepted: number; rejected: number; implemented: number };
  };
  pending_decisions: Array<{
    decision: Decision;
    age_days: number;
    age_bucket: string;
    stale: boolean;
    open_conflict_ids: string[];
    needs_attention: boolean;
  }>;
};

type PriorityStatus = "proposed" | "active" | "at_risk" | "paused" | "achieved" | "dropped";
type Priority = {
  id: string; owner_id: string; title: string; description: string | null; status: PriorityStatus;
  target_date: string | null; entity_id: string | null; status_changed_at: string; closed_at: string | null;
  created_at: string; updated_at: string;
};
type PriorityEvent = {
  id: string; owner_id: string; priority_id: string; from_status: PriorityStatus | null;
  to_status: PriorityStatus; note: string | null; created_at: string;
};
type RiskType = "overdue_commitment" | "repeated_carry_forward" | "stale_decision" | "decision_conflict" | "priority_at_risk" | "recurring_risk";
type RiskSeverity = "low" | "medium" | "high";
type CrossMeetingRisk = {
  risk_type: RiskType;
  severity: RiskSeverity;
  title: string;
  detail: string;
  subject_type: string | null;
  subject_id: string | null;
  meeting_ids: string[];
  evidence: Record<string, unknown>;
};
type RiskReviewState = "dismissed" | "resolved";
type RiskReview = { source_key: string; risk_type: RiskType; state: RiskReviewState; note: string | null };
type ConflictReviewState = "open" | "confirmed" | "dismissed";
type DecisionConflict = {
  id: string;
  owner_id: string;
  decision_a_id: string;
  decision_b_id: string;
  conflict_type: "opposite_action" | "antonym" | "value_mismatch";
  similarity: number;
  reasons: string[];
  review_state: ConflictReviewState;
  detected_by: string;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};
type ConflictReview = { review_state: "confirmed" | "dismissed" };

type EscalationState = "suggested" | "accepted" | "dismissed" | "resolved";
type Escalation = {
  id: string; owner_id: string; source_key: string;
  trigger_type: "overdue_commitment" | "repeated_carry_forward" | "stale_decision" | "decision_conflict" | "priority_at_risk";
  severity: "medium" | "high"; subject_type: "commitment" | "decision" | "priority";
  subject_id: string; title: string; rationale: string; evidence: Record<string, unknown>;
  suggested_recipient: string | null; suggested_message: string | null;
  state: EscalationState; state_note: string | null; state_changed_at: string; created_at: string;
};


type MemoryAlias = { id: string; entity_id: string; alias: string };
type IngestionRun = { id: string; meeting_id: string; status: "processing" | "succeeded" | "failed"; attempt_count: number; error_code: string | null; updated_at: string };
type Tab = "overview" | "decisions" | "priorities" | "conflicts" | "risks" | "escalations" | "observations" | "entities" | "timeline";
type RetentionPolicy = {
  retention_days: number;
  cleanup_schedule_utc: string;
  policy_scope: string[];
  excluded_data: string[];
};
type Briefing = {
  generated_at: string;
  summary: {
    pending_decisions: number; open_commitments: number; overdue_commitments: number;
    due_soon_commitments: number; observations_to_review: number; recent_interactions: number;
  };
  open_commitments: Array<{ id: string; text: string; assignee: string | null; due_date: string | null }>;
};
type SearchResults = {
  entities: Entity[];
  aliases: Array<{ id: string; alias: string; entity: { canonical_name: string; entity_type: string } | null }>;
  observations: Observation[];
  decisions: Decision[];
  timeline: TimelineEntry[];
  commitments: Array<{ id: string; text: string; assignee: string | null; due_date: string | null; meeting_id: string }>;
};
type MeetingPrep = {
  generated_at: string;
  entity: Entity;
  aliases: MemoryAlias[];
  observations: Observation[];
  decisions: Decision[];
  relationships: Relationship[];
  recent_interactions: TimelineEntry[];
  open_commitments: Array<{ id: string; text: string; assignee: string | null; due_date: string | null }>;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}
function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Date unavailable";
}
function secondsLabel(value: number | null) {
  return value === null ? "Timestamp unavailable" : `Evidence at ${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}`;
}

export default function ExecutiveMemoryPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [tab, setTab] = useState<Tab>("overview");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [aliases, setAliases] = useState<MemoryAlias[]>([]);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [priorities, setPriorities] = useState<Priority[]>([]);
  const [conflicts, setConflicts] = useState<DecisionConflict[]>([]);
  const [conflictScanCount, setConflictScanCount] = useState<number | null>(null);
  const [conflictFilter, setConflictFilter] = useState<"open" | "confirmed" | "dismissed" | "all">("open");
  const [conflictBusyId, setConflictBusyId] = useState<string | null>(null);
  const [priorityTitle, setPriorityTitle] = useState("");
  const [priorityDescription, setPriorityDescription] = useState("");
  const [priorityTargetDate, setPriorityTargetDate] = useState("");
  const [priorityEntityId, setPriorityEntityId] = useState("");
  const [priorityNotes, setPriorityNotes] = useState<Record<string, string>>({});
  const [priorityEvents, setPriorityEvents] = useState<Record<string, PriorityEvent[]>>({});
  const [priorityEventsOpen, setPriorityEventsOpen] = useState<string | null>(null);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [risks, setRisks] = useState<CrossMeetingRisk[]>([]);
  const [riskReviews, setRiskReviews] = useState<RiskReview[]>([]);
  const [riskSeverity, setRiskSeverity] = useState<"low" | "medium" | "high">("low");
  const [riskBusyKey, setRiskBusyKey] = useState<string | null>(null);
  const [escalationGenerationBusy, setEscalationGenerationBusy] = useState(false);

  const [decisionLinks, setDecisionLinks] = useState<DecisionLink[]>([]);
  const [ingestionRuns, setIngestionRuns] = useState<IngestionRun[]>([]);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [decisionDashboard, setDecisionDashboard] = useState<DecisionDashboard | null>(null);
  const [retentionPolicy, setRetentionPolicy] = useState<RetentionPolicy | null>(null);
  const [briefingPeriod, setBriefingPeriod] = useState<"day" | "week">("week");
  const [prepContext, setPrepContext] = useState<MeetingPrep | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [entityName, setEntityName] = useState("");
  const [entityType, setEntityType] = useState<Entity["entity_type"]>("person");
  const [relationshipSource, setRelationshipSource] = useState("");
  const [relationshipTarget, setRelationshipTarget] = useState("");
  const [relationshipType, setRelationshipType] = useState("works_with");
  const [observationEntity, setObservationEntity] = useState<Record<string, string>>({});
  const [observationEdits, setObservationEdits] = useState<Record<string, string>>({});
  const [aliasInputs, setAliasInputs] = useState<Record<string, string>>({});
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decisionEntitySelection, setDecisionEntitySelection] = useState<Record<string, string>>({});
  const [supersedeSelection, setSupersedeSelection] = useState<Record<string, string>>({});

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

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [entityRows, aliasRows, observationRows, decisionRows, timelineRows, relationshipRows, briefingRow, decisionLinkRows, ingestionRunRows, retentionRow, decisionDashboardRow, priorityRows, escalationRows, riskResult, riskReviewRows, conflictRows] = await Promise.all([
        apiRequest<Entity[]>("/api/v1/memory/entities?limit=200", token),
        apiRequest<MemoryAlias[]>("/api/v1/memory/aliases?limit=500", token).catch(() => []),
        apiRequest<Observation[]>("/api/v1/memory/observations?review_state=suggested&limit=200", token),
        apiRequest<Decision[]>("/api/v1/memory/decisions?limit=200", token),
        apiRequest<TimelineEntry[]>("/api/v1/memory/timeline?limit=200", token),
        apiRequest<Relationship[]>("/api/v1/memory/relationships?limit=200", token),
        apiRequest<Briefing>(`/api/v1/memory/briefing?period=${briefingPeriod}`, token).catch(() => null),
        apiRequest<DecisionLink[]>("/api/v1/memory/decision-links?limit=200", token).catch(() => []),
        apiRequest<IngestionRun[]>("/api/v1/memory/ingestion-runs?limit=100", token).catch(() => []),
        apiRequest<RetentionPolicy>("/api/v1/memory/retention", token).catch(() => null),
        apiRequest<DecisionDashboard>("/api/v1/memory/decision-dashboard?stale_after_days=14", token).catch(() => null),
        apiRequest<Priority[]>("/api/v1/memory/priorities?limit=200", token).catch(() => []),
        apiRequest<Escalation[]>("/api/v1/memory/escalations?limit=200", token).catch(() => []),
        apiRequest<{ risks: CrossMeetingRisk[] }>(`/api/v1/memory/risks?min_severity=${riskSeverity}`, token).catch(() => ({ risks: [] })),
        apiRequest<RiskReview[]>("/api/v1/memory/risk-reviews?limit=500", token).catch(() => []),
        apiRequest<DecisionConflict[]>(`/api/v1/memory/decision-conflicts?review_state=${conflictFilter === "all" ? "" : conflictFilter}&limit=200`, token).catch(() => []),
      ]);
      setEntities(entityRows);
      setAliases(aliasRows);
      setObservations(observationRows);
      setDecisions(decisionRows);
      setPriorities(priorityRows);
      setDecisionLinks(decisionLinkRows);
      setIngestionRuns(ingestionRunRows);
      setTimeline(timelineRows);
      setRelationships(relationshipRows);
      setBriefing(briefingRow);
      setRetentionPolicy(retentionRow);
      setDecisionDashboard(decisionDashboardRow);
      setEscalations(escalationRows);
      setRisks(riskResult.risks);
      setRiskReviews(riskReviewRows);
      setConflicts(conflictRows);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [token, briefingPeriod, riskSeverity, conflictFilter]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [token, load]);

  const activeEntities = useMemo(() => entities.filter((entity) => entity.lifecycle_state === "active"), [entities]);
  const pendingDecisions = decisions.filter((decision) => decision.status === "proposed");
  const entityNameById = useMemo(() => new Map(entities.map((entity) => [entity.id, entity.canonical_name])), [entities]);
  const decisionTitleById = useMemo(() => new Map(decisions.map((decision) => [decision.id, decision.title])), [decisions]);

  const scanDecisionConflicts = async () => {
    if (!token || busyId === "decision-conflict-scan") return;
    setBusyId("decision-conflict-scan"); setError(""); setNotice("");
    try {
      const result = await apiRequest<{ created: number }>("/api/v1/memory/decision-conflicts/scan", token, { method: "POST" });
      setConflictScanCount(result.created);
      setNotice(`Conflict scan completed. ${result.created} new candidate(s) recorded.`);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const reviewDecisionConflict = async (item: DecisionConflict, review_state: "confirmed" | "dismissed") => {
    if (!token || conflictBusyId) return;
    setConflictBusyId(item.id); setError(""); setNotice("");
    try {
      const updated = await apiRequest<DecisionConflict>(`/api/v1/memory/decision-conflicts/${item.id}`, token, {
        method: "PATCH", body: JSON.stringify({ review_state }),
      });
      setConflicts((current) => current.map((row) => row.id === updated.id ? updated : row));
      setNotice(`Conflict ${review_state}. Source decisions remain unchanged.`);
    } catch (e) { setError(message(e)); }
    finally { setConflictBusyId(null); }
  };
  const reviewRisk = async (item: CrossMeetingRisk, state: RiskReviewState) => {
    if (!token || riskBusyKey) return;
    const sourceKey = [item.risk_type, item.subject_type || "workspace", item.subject_id || item.meeting_ids.join(",")].join(":");
    setRiskBusyKey(sourceKey); setError(""); setNotice("");
    try {
      const updated = await apiRequest<RiskReview>("/api/v1/memory/risk-reviews", token, {
        method: "POST",
        body: JSON.stringify({ source_key: sourceKey, risk_type: item.risk_type, state, note: null }),
      });
      setRiskReviews((current) => [...current.filter((row) => row.source_key !== updated.source_key), updated]);
      setNotice(`Risk marked ${state}. Source records remain unchanged.`);
    } catch (e) { setError(message(e)); }
    finally { setRiskBusyKey(null); }
  };
  const generateEscalations = async () => {
    if (!token) return;
    setEscalationGenerationBusy(true); setError(""); setNotice("");
    try {
      const result = await apiRequest<{ considered: number; created: number; already_tracked: number }>(
        "/api/v1/memory/escalations/generate", token, { method: "POST" },
      );
      setNotice(`Escalation analysis complete: ${result.created} new suggestions from ${result.considered} candidates; ${result.already_tracked} already tracked.`);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setEscalationGenerationBusy(false); }
  };

  const updateEscalation = async (item: Escalation, state: Exclude<EscalationState, "suggested">) => {
    if (!token) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const updated = await apiRequest<Escalation>(`/api/v1/memory/escalations/${item.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ state, note: null }),
      });
      setEscalations((current) => current.map((row) => row.id === updated.id ? updated : row));
      setNotice(`Escalation suggestion marked ${state}.`);
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const createPriority = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !priorityTitle.trim()) return;
    setBusyId("priority-create"); setError(""); setNotice("");
    try {
      const created = await apiRequest<Priority>("/api/v1/memory/priorities", token, {
        method: "POST",
        body: JSON.stringify({
          title: priorityTitle.trim(),
          description: priorityDescription.trim() || null,
          target_date: priorityTargetDate || null,
          entity_id: priorityEntityId || null,
        }),
      });
      setPriorities((current) => [created, ...current]);
      setPriorityTitle(""); setPriorityDescription(""); setPriorityTargetDate(""); setPriorityEntityId("");
      setNotice("Strategic priority created.");
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const transitionPriority = async (item: Priority, to_status: PriorityStatus) => {
    if (!token || to_status === item.status) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const updated = await apiRequest<Priority>(`/api/v1/memory/priorities/${item.id}/transition`, token, {
        method: "POST",
        body: JSON.stringify({
          expected_status: item.status,
          to_status,
          note: priorityNotes[item.id]?.trim() || null,
        }),
      });
      setPriorities((current) => current.map((row) => row.id === updated.id ? updated : row));
      setNotice(`Priority moved to ${updated.status.replaceAll("_", " ")}.`);
      if (priorityEvents[item.id]) {
        const events = await apiRequest<PriorityEvent[]>(`/api/v1/memory/priorities/${item.id}/events`, token);
        setPriorityEvents((current) => ({ ...current, [item.id]: events }));
      }
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const togglePriorityEvents = async (item: Priority) => {
    if (!token) return;
    if (priorityEventsOpen === item.id) { setPriorityEventsOpen(null); return; }
    setPriorityEventsOpen(item.id);
    if (priorityEvents[item.id]) return;
    try {
      const events = await apiRequest<PriorityEvent[]>(`/api/v1/memory/priorities/${item.id}/events`, token);
      setPriorityEvents((current) => ({ ...current, [item.id]: events }));
    } catch (e) { setError(message(e)); }
  };

  const createEntity = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !entityName.trim()) return;
    setBusyId("entity-create"); setError(""); setNotice("");
    try {
      await apiRequest<Entity>("/api/v1/memory/entities", token, {
        method: "POST", body: JSON.stringify({ entity_type: entityType, canonical_name: entityName.trim() }),
      });
      setEntityName(""); setNotice("Memory entity created."); await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const prepareForEntity = async (entity: Entity) => {
    if (!token) return;
    setBusyId(`prep-${entity.id}`); setError(""); setNotice("");
    try {
      const context = await apiRequest<MeetingPrep>(
        `/api/v1/memory/meeting-prep?entity_id=${entity.id}`,
        token,
      );
      setPrepContext(context);
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const createAlias = async (entity: Entity) => {
    if (!token || !aliasInputs[entity.id]?.trim()) return;
    setBusyId(entity.id); setError(""); setNotice("");
    try {
      await apiRequest<MemoryAlias>(`/api/v1/memory/entities/${entity.id}/aliases`, token, {
        method: "POST",
        body: JSON.stringify({ alias: aliasInputs[entity.id].trim() }),
      });
      setAliasInputs((current) => ({ ...current, [entity.id]: "" }));
      setNotice(`Alias added for ${entity.canonical_name}.`);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const createRelationship = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !relationshipSource || !relationshipTarget || relationshipSource === relationshipTarget) return;
    setBusyId("relationship-create"); setError(""); setNotice("");
    try {
      await apiRequest<Relationship>("/api/v1/memory/relationships", token, {
        method: "POST",
        body: JSON.stringify({ source_entity_id: relationshipSource, target_entity_id: relationshipTarget, relationship_type: relationshipType, provenance: "user" }),
      });
      setNotice("Relationship added."); await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const reviewObservation = async (item: Observation, review_state: "confirmed" | "corrected" | "rejected") => {
    if (!token) return;
    const selectedEntity = Object.prototype.hasOwnProperty.call(observationEntity, item.id)
      ? observationEntity[item.id]
      : item.entity_id || "";
    const entityPayload = ["confirmed", "corrected"].includes(review_state)
      ? selectedEntity
        ? { entity_id: selectedEntity }
        : item.entity_id
          ? { clear_entity: true }
          : {}
      : {};
    setBusyId(item.id); setError(""); setNotice("");
    try {
      await apiRequest<Observation>(`/api/v1/memory/observations/${item.id}/review`, token, {
        method: "PATCH",
        body: JSON.stringify({
          review_state,
          ...(review_state === "corrected" ? { content: (observationEdits[item.id] || item.content).trim() } : {}),
          ...entityPayload,
        }),
      });
      setNotice(review_state === "confirmed" ? "Observation confirmed." : review_state === "corrected" ? "Observation correction saved." : "Observation rejected.");
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const deleteAllMemory = async () => {
    if (!token) return;
    if (!window.confirm("Permanently delete all Executive Memory entities, aliases, observations, decisions, interaction timelines and ingestion history? Meetings, transcripts and Commitment Ledger items will remain. This cannot be undone.")) return;
    setDeleteAllBusy(true); setError(""); setNotice("");
    try {
      const deleted = await apiRequest<Record<string, number>>("/api/v1/memory", token, { method: "DELETE" });
      setNotice(`Executive Memory deleted: ${Object.values(deleted).reduce((total, count) => total + count, 0)} records removed.`);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setDeleteAllBusy(false); }
  };

  const exportMemory = async () => {
    if (!token) return;
    setExportBusy(true); setError(""); setNotice("");
    try {
      const data = await apiRequest<Record<string, unknown>>("/api/v1/memory/export", token);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `meeting-intelligence-memory-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice("Memory export prepared.");
    } catch (e) { setError(message(e)); }
    finally { setExportBusy(false); }
  };

  const retryIngestion = async (run: IngestionRun) => {
    if (!token) return;
    setBusyId(run.id); setError(""); setNotice("");
    try {
      await apiRequest(
        `/api/v1/memory/ingestion-runs/${run.id}/retry`,
        token,
        { method: "POST" },
      );
      setNotice("Memory ingestion retry completed.");
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const linkDecisionEntity = async (decision: Decision) => {
    if (!token) return;
    const entityId = decisionEntitySelection[decision.id];
    if (!entityId) return;
    setBusyId(decision.id); setError(""); setNotice("");
    try {
      await apiRequest<Decision>(
        `/api/v1/memory/decisions/${decision.id}/revisions`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            expected_revision: decision.current_revision,
            entity_id: entityId,
            change_note: "Linked decision to an executive memory entity.",
          }),
        },
      );
      setDecisionEntitySelection((current) => ({ ...current, [decision.id]: "" }));
      setNotice("Decision linked to the selected entity; the change is recorded in its revision history.");
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const supersedeDecision = async (newer: Decision) => {
    if (!token) return;
    const previous = decisions.find((item) => item.id === supersedeSelection[newer.id]);
    if (!previous) return;
    setBusyId(newer.id); setError(""); setNotice("");
    try {
      await apiRequest(
        `/api/v1/memory/decisions/${newer.id}/supersede`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            previous_decision_id: previous.id,
            expected_revision: previous.current_revision,
            change_note: decisionNotes[newer.id]?.trim() || "Superseded by a newer accepted decision.",
          }),
        },
      );
      setSupersedeSelection((current) => ({ ...current, [newer.id]: "" }));
      setDecisionNotes((current) => ({ ...current, [newer.id]: "" }));
      setNotice("Previous decision superseded and linked to the newer decision.");
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const searchMemory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || searchQuery.trim().length < 2) return;
    setSearchBusy(true); setError("");
    try {
      const result = await apiRequest<SearchResults>(
        `/api/v1/memory/search?q=${encodeURIComponent(searchQuery.trim())}&limit=20`,
        token,
      );
      setSearchResults(result);
    } catch (e) { setError(message(e)); }
    finally { setSearchBusy(false); }
  };

  const deleteMemoryRecord = async (kind: "observation" | "decision", id: string) => {
    if (!token) return;
    const label = kind === "observation" ? "memory observation" : "decision and its revision history";
    if (!window.confirm(`Permanently delete this ${label}? This cannot be undone.`)) return;
    setBusyId(id); setError(""); setNotice("");
    try {
      await apiRequest<void>(`/api/v1/memory/${kind === "observation" ? "observations" : "decisions"}/${id}`, token, { method: "DELETE" });
      setNotice(`${kind === "observation" ? "Observation" : "Decision"} deleted.`);
      await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  const updateDecision = async (item: Decision, status: "accepted" | "rejected" | "implemented" | "reversed") => {
    if (!token) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      await apiRequest<Decision>(`/api/v1/memory/decisions/${item.id}/revisions`, token, {
        method: "POST",
        body: JSON.stringify({
          expected_revision: item.current_revision,
          status,
          change_note: decisionNotes[item.id]?.trim() || `Status changed to ${status} by user review.`,
        }),
      });
      setDecisionNotes((current) => ({ ...current, [item.id]: "" }));
      setNotice(`Decision updated: ${status}.`); await load();
    } catch (e) { setError(message(e)); }
    finally { setBusyId(null); }
  };

  if (!authReady) return <main className={styles.center}><LoaderCircle className={styles.spin} /> Checking your session…</main>;
  if (!session) return <main className={styles.center}><section className={styles.authCard}><ShieldCheck size={28} /><h1>Sign in to view Executive Memory</h1><p>Your memory is private and tied to your Meeting Workspace account.</p>{!isSupabaseConfigured && <p className={styles.authWarning}>Supabase authentication is not configured in this environment.</p>}<Link href="/" className={styles.primaryLink}>Go to sign in</Link></section></main>;

  return <main className={styles.page}>
    <header className={styles.header}>
      <div><Link href="/" className={styles.back}><ArrowLeft size={15} /> Workspace</Link><p className={styles.eyebrow}>PHASE 4 · PERSONAL INTELLIGENCE</p><h1>Executive Memory</h1><p className={styles.subtitle}>Evidence-backed context that connects people, projects, decisions and meetings.</p></div>
      <div className={styles.headerActions}><button className={styles.refresh} onClick={() => void exportMemory()} disabled={exportBusy}><Download size={15} /> {exportBusy ? "Exporting…" : "Export memory"}</button><button className={styles.refresh} onClick={() => void load()} disabled={loading}><RefreshCw size={15} className={loading ? styles.spin : ""} /> Refresh</button></div>
    </header>
    {!apiConfigured && <div className={styles.alert}>Backend API is not configured. Set NEXT_PUBLIC_API_BASE_URL to connect Executive Memory.</div>}
    {error && <div className={styles.error}><CircleAlert size={16} />{error}<button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
    {notice && <div className={styles.notice}><Check size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={15} /></button></div>}
    <section className={styles.summary}>
      <div><span>Memory entities</span><strong>{activeEntities.length}</strong></div>
      <div><span>Observations to review</span><strong>{observations.length}</strong></div>
      <div><span>Proposed decisions</span><strong>{pendingDecisions.length}</strong></div>
      <div><span>Meetings in timeline</span><strong>{timeline.length}</strong></div>
    </section>
    <nav className={styles.tabs} aria-label="Executive Memory sections">
      {([
        ["overview", "Overview"], ["decisions", "Decision ledger"], ["priorities", "Strategic priorities"], ["conflicts", "Decision conflicts"], ["risks", "Cross-meeting risks"], ["escalations", "Escalations"], ["observations", "Memory review"], ["entities", "People & projects"], ["timeline", "Timeline"],
      ] as [Tab, string][]).map(([value, label]) => <button key={value} onClick={() => setTab(value)} className={tab === value ? styles.selected : ""}>{label}</button>)}
    </nav>
    {loading && entities.length === 0 && <div className={styles.empty}><LoaderCircle className={styles.spin} /> Loading Executive Memory…</div>}
    {tab === "overview" && <section className={styles.panel}>
      <div className={styles.panelHead}><Scale size={18} /><h2>Pending decision dashboard</h2><span className={styles.pill}>Stale after {decisionDashboard?.stale_after_days ?? 14} days</span></div>
      <p className={styles.muted}>Age, conflicts and review workload for proposed decisions. The dashboard is scoped to your authenticated workspace.</p>
      <div className={styles.briefingMetrics}>
        <span><strong>{decisionDashboard?.summary.pending ?? 0}</strong> pending</span>
        <span><strong>{decisionDashboard?.summary.stale ?? 0}</strong> stale</span>
        <span><strong>{decisionDashboard?.summary.with_open_conflicts ?? 0}</strong> with conflicts</span>
        <span><strong>{decisionDashboard?.summary.oldest_age_days ?? 0}</strong> days oldest</span>
      </div>
      {decisionDashboard?.pending_decisions.slice(0, 8).map((item) => (
        <div className={styles.briefingItem} key={item.decision.id}>
          <div className={styles.cardTop}>
            <span className={styles.pill}>{item.age_bucket} days</span>
            {item.needs_attention && <span className={styles.pill}>Needs attention</span>}
          </div>
          <strong>{item.decision.title}</strong>
          <small>{item.age_days} days pending · {item.open_conflict_ids.length} open conflicts</small>
        </div>
      ))}
      {decisionDashboard && decisionDashboard.pending_decisions.length === 0 && <div className={styles.empty}>No proposed decisions are waiting for review.</div>}
      <div className={styles.reviewActions}><button className={styles.linkButton} onClick={() => setTab("decisions")}>Open decision ledger →</button></div>
      {decisionDashboard && <small className={styles.generated}>Updated {dateLabel(decisionDashboard.generated_at)}</small>}
    </section>}
    {tab === "overview" && <div className={styles.grid}>
      <section className={styles.panel}><div className={styles.panelHead}><BrainCircuit size={18} /><h2>Memory review queue</h2></div><p className={styles.muted}>Extracted facts remain suggestions until you confirm or reject them.</p><strong className={styles.bigNumber}>{observations.length}</strong><button className={styles.linkButton} onClick={() => setTab("observations")}>Review observations →</button></section>
      <section className={styles.panel}><div className={styles.panelHead}><Scale size={18} /><h2>Decision ledger</h2></div><p className={styles.muted}>Proposed decisions are retained with their source meeting and evidence timestamp.</p><strong className={styles.bigNumber}>{pendingDecisions.length}</strong><button className={styles.linkButton} onClick={() => setTab("decisions")}>Review decisions →</button></section>
      <section className={styles.panel}><div className={styles.panelHead}><Network size={18} /><h2>Entity graph</h2></div><p className={styles.muted}>Build a personal map of people, accounts, projects and topics.</p><strong className={styles.bigNumber}>{activeEntities.length} <small>entities · {relationships.length} links</small></strong><button className={styles.linkButton} onClick={() => setTab("entities")}>Manage entities →</button></section>
      <section className={styles.panel}><div className={styles.panelHead}><Clock3 size={18} /><h2>Interaction timeline</h2></div><p className={styles.muted}>Recent meetings are retained as evidence-backed interaction summaries.</p><strong className={styles.bigNumber}>{timeline.length}</strong><button className={styles.linkButton} onClick={() => setTab("timeline")}>Open timeline →</button></section>
    </div>}
    {tab === "overview" && <section className={styles.grid}>
      <div className={styles.panel}>
        <div className={styles.panelHead}><Clock3 size={18} /><h2>Executive briefing</h2><select className={styles.periodSelect} aria-label="Briefing period" value={briefingPeriod} onChange={(e) => setBriefingPeriod(e.target.value as "day" | "week")}><option value="day">Today</option><option value="week">This week</option></select></div>
        <p className={styles.muted}>A current view of unresolved work across your meetings.</p>
        <div className={styles.briefingMetrics}>
          <span><strong>{briefing?.summary.open_commitments ?? 0}</strong> open commitments</span>
          <span><strong>{briefing?.summary.overdue_commitments ?? 0}</strong> overdue</span>
          <span><strong>{briefing?.summary.due_soon_commitments ?? 0}</strong> due this week</span>
          <span><strong>{briefing?.summary.pending_decisions ?? 0}</strong> proposed decisions</span>
        </div>
        {(briefing?.open_commitments || []).slice(0, 4).map((item) => <div className={styles.briefingItem} key={item.id}>
          <strong>{item.text}</strong><small>{item.assignee || "Unassigned"} · {item.due_date ? dateLabel(item.due_date) : "No due date"}</small>
        </div>)}
        <small className={styles.generated}>Updated {briefing ? dateLabel(briefing.generated_at) : "when loaded"}</small>
        <section className={styles.retentionCard} aria-labelledby="retention-policy-title">
          <div className={styles.retentionHead}>
            <h3 id="retention-policy-title">Executive Memory retention</h3>
            <strong>{retentionPolicy?.retention_days ?? 365} days</strong>
          </div>
          <p className={styles.muted}>Derived Executive Memory is automatically deleted after 365 days. Cleanup runs daily ({retentionPolicy?.cleanup_schedule_utc ?? "02:17 UTC"}).</p>
          <p className={styles.retentionFoot}>This covers entities, aliases, relationships, observations, decisions, decision history, interaction summaries and ingestion history. Original meetings, transcripts, recordings and Commitment Ledger items are not deleted by this policy.</p>
          <div className={styles.reviewActions}>
            <button className={styles.refresh} onClick={() => void exportMemory()} disabled={exportBusy}><Download size={15} /> {exportBusy ? "Exporting…" : "Export JSON"}</button>
            <button className={styles.reject} onClick={() => void deleteAllMemory()} disabled={deleteAllBusy}>{deleteAllBusy ? "Deleting…" : "Delete all Executive Memory"}</button>
          </div>
          <small className={styles.retentionFoot}>You can export your memory at any time or delete it immediately. Deletion cannot be undone.</small>
        </section>
      </div>
      <div className={styles.panel}>
        <div className={styles.panelHead}><BrainCircuit size={18} /><h2>Search across memory</h2></div>
        <p className={styles.muted}>Find evidence-backed observations, decisions and meeting interactions across your workspace.</p>
        <form className={styles.searchForm} onSubmit={searchMemory}>
          <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search a person, project or decision…" minLength={2} maxLength={200} />
          <button className={styles.primary} disabled={searchBusy || searchQuery.trim().length < 2}>{searchBusy ? "Searching…" : "Search"}</button>
        </form>
        {searchResults && <div className={styles.searchResults}>
          <strong>{searchResults.entities.length + searchResults.aliases.length + searchResults.observations.length + searchResults.decisions.length + searchResults.timeline.length + searchResults.commitments.length} matches across memory, decisions, meetings and commitments</strong>
          {searchResults.entities.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Entity · {item.entity_type}</span><strong>{item.canonical_name}</strong></div>)}
          {searchResults.aliases.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Alias</span><strong>{item.alias}</strong><small>{item.entity?.canonical_name || "Known entity"}</small></div>)}
          {searchResults.decisions.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Decision</span><strong>{item.title}</strong><small>{item.decision_text}</small></div>)}
          {searchResults.observations.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Observation</span><strong>{item.content}</strong><small>Meeting {item.source_meeting_id} · {secondsLabel(item.evidence_start_seconds)}</small></div>)}
          {searchResults.timeline.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Meeting</span><strong>{item.summary}</strong><small>{dateLabel(item.occurred_at || item.created_at)}</small></div>)}
          {searchResults.commitments.slice(0, 3).map((item) => <div className={styles.briefingItem} key={item.id}><span className={styles.pill}>Commitment</span><strong>{item.text}</strong><small>{item.assignee || "Unassigned"} · {item.due_date ? dateLabel(item.due_date) : "No due date"}</small></div>)}
        </div>}
      </div>
    </section>}
    {tab === "overview" && <section className={styles.panel}>
      <div className={styles.panelHead}><RefreshCw size={18} /><h2>Ingestion health & recovery</h2></div>
      <p className={styles.muted}>Failed memory ingestions are retained and can be retried safely from their original meeting artifact.</p>
      {ingestionRuns.filter((run) => run.status === "failed").length === 0
        ? <div className={styles.empty}>No failed memory ingestion runs.</div>
        : ingestionRuns.filter((run) => run.status === "failed").map((run) => <div className={styles.briefingItem} key={run.id}>
          <strong>Meeting {run.meeting_id}</strong>
          <small>Attempt {run.attempt_count} · {run.error_code || "Ingestion failed"} · {dateLabel(run.updated_at)}</small>
          <button className={styles.secondary} disabled={busyId === run.id} onClick={() => void retryIngestion(run)}>Retry ingestion</button>
        </div>)}
    </section>}
    {tab === "conflicts" && <section className={styles.section}>
      <div className={styles.sectionHead}>
        <div><h2>Decision conflict inbox</h2><p>Compare opposing or inconsistent decisions, inspect the underlying decision text and confirm or dismiss candidates. Review state does not alter either source decision.</p></div>
        <span>{conflicts.filter((item) => item.review_state === "open").length} open conflicts</span>
      </div>
      <div className={styles.panel}>
        <div className={styles.reviewActions}>
          <label htmlFor="conflict-filter">Review state</label>
          <select id="conflict-filter" value={conflictFilter} onChange={(e) => setConflictFilter(e.target.value as "open" | "confirmed" | "dismissed" | "all")}>
            <option value="open">Open</option><option value="confirmed">Confirmed</option><option value="dismissed">Dismissed</option><option value="all">All states</option>
          </select>
          <button className={styles.primary} disabled={busyId === "decision-conflict-scan"} onClick={() => void scanDecisionConflicts()}>{busyId === "decision-conflict-scan" ? "Scanning…" : "Scan for conflicts"}</button>
          <button className={styles.refresh} disabled={loading} onClick={() => void load()}>Refresh</button>
        </div>
        {conflictScanCount !== null && <p className={styles.generated}>Last scan created {conflictScanCount} new candidates.</p>}
      </div>
      {conflicts.length === 0 ? <div className={styles.empty}>No decision conflicts match this review state.</div> : <div className={styles.list}>
        {conflicts.map((item) => {
          const a = decisions.find((decision) => decision.id === item.decision_a_id);
          const b = decisions.find((decision) => decision.id === item.decision_b_id);
          return <article className={styles.card} key={item.id}>
            <div className={styles.cardTop}><span className={styles.pill}>{item.conflict_type.replace(/_/g, " ")} · {Math.round(item.similarity * 100)}% similarity</span><span className={styles.revision}>{item.review_state}</span></div>
            <h3>{a?.title || `Decision ${item.decision_a_id}`}</h3>
            <p>{a?.decision_text || "Source decision text unavailable."}</p>
            <div className={styles.evidence}>Compared with</div>
            <h3>{b?.title || `Decision ${item.decision_b_id}`}</h3>
            <p>{b?.decision_text || "Source decision text unavailable."}</p>
            {item.reasons.length > 0 && <div className={styles.evidence}>Why flagged: {item.reasons.join(" · ")}</div>}
            <div className={styles.evidence}>Decision A <code>{item.decision_a_id}</code> · Decision B <code>{item.decision_b_id}</code></div>
            {item.review_state === "open" && <div className={styles.reviewActions}>
              <button className={styles.reject} disabled={conflictBusyId === item.id} onClick={() => void reviewDecisionConflict(item, "dismissed")}>Dismiss</button>
              <button className={styles.primary} disabled={conflictBusyId === item.id} onClick={() => void reviewDecisionConflict(item, "confirmed")}>Confirm conflict</button>
            </div>}
            <small className={styles.generated}>Detector: {item.detected_by} · source decisions remain unchanged</small>
          </article>;
        })}
      </div>}
    </section>}
    {tab === "risks" && <section className={styles.section}>
      <div className={styles.sectionHead}>
        <div><h2>Cross-meeting risk review</h2><p>Review evidence-backed risk candidates across commitments, decisions, priorities and memory. Review state is stored separately; source records are never changed.</p></div>
        <span>{risks.length} candidates</span>
      </div>
      <div className={styles.panel}>
        <div className={styles.reviewActions}>
          <label htmlFor="risk-min-severity">Minimum severity</label>
          <select id="risk-min-severity" value={riskSeverity} onChange={(e) => setRiskSeverity(e.target.value as "low" | "medium" | "high")}>
            <option value="low">All severities</option><option value="medium">Medium and high</option><option value="high">High only</option>
          </select>
          <button className={styles.refresh} onClick={() => void load()} disabled={loading}>Refresh risks</button>
        </div>
      </div>
      {risks.length === 0 ? <div className={styles.empty}>No risks match this severity filter.</div> : <div className={styles.list}>
        {risks.map((item) => {
          const sourceKey = [item.risk_type, item.subject_type || "workspace", item.subject_id || item.meeting_ids.join(",")].join(":");
          const review = riskReviews.find((row) => row.source_key === sourceKey);
          return <article className={styles.card} key={sourceKey}>
            <div className={styles.cardTop}><span className={styles.pill}>{item.severity} · {item.risk_type.replace(/_/g, " ")}</span><span className={styles.revision}>{review?.state || "open"}</span></div>
            <h3>{item.title}</h3><p>{item.detail}</p>
            {item.subject_type && item.subject_id && <div className={styles.evidence}>Source: {item.subject_type} · <code>{item.subject_id}</code></div>}
            {item.meeting_ids.length > 0 && <div className={styles.evidence}>Meetings: {item.meeting_ids.map((id) => <code key={id}>{id} </code>)}</div>}
            <details className={styles.searchResults}><summary>Inspect evidence</summary><pre>{JSON.stringify(item.evidence, null, 2)}</pre></details>
            {!review && <div className={styles.reviewActions}>
              <button className={styles.reject} disabled={riskBusyKey === sourceKey} onClick={() => void reviewRisk(item, "dismissed")}>Dismiss candidate</button>
              <button className={styles.primary} disabled={riskBusyKey === sourceKey} onClick={() => void reviewRisk(item, "resolved")}>Mark reviewed / resolved</button>
            </div>}
            <small className={styles.generated}>Derived from current owner-scoped records · no source mutation</small>
          </article>;
        })}
      </div>}
    </section>}
    {tab === "escalations" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>Commitment and decision escalations</h2><p>Review suggested escalations from overdue work, repeated carry-forwards, stale decisions, conflicts and at-risk priorities. Suggestions never send messages.</p></div><span>{escalations.filter((item) => item.state === "suggested").length} awaiting review</span></div>
      <div className={styles.panel}>
        <div className={styles.reviewActions}>
          <p className={styles.muted}>Generate deterministic suggestions from your current owner-scoped workspace evidence. Existing dismissed or tracked suggestions are not duplicated.</p>
          <button className={styles.primary} onClick={() => void generateEscalations()} disabled={escalationGenerationBusy}>{escalationGenerationBusy ? "Analysing…" : "Generate suggestions"}</button>
        </div>
      </div>
      {escalations.length === 0 ? <div className={styles.empty}>No escalation suggestions yet. Run the analysis when you are ready.</div> : <div className={styles.list}>
        {escalations.map((item) => {
          const allowed: Record<EscalationState, Exclude<EscalationState, "suggested">[]> = {
            suggested: ["accepted", "dismissed"],
            accepted: ["dismissed", "resolved"],
            dismissed: [],
            resolved: [],
          };
          return <article className={styles.card} key={item.id}>
            <div className={styles.cardTop}><span className={styles.pill}>{item.severity} · {item.trigger_type.replace(/_/g, " ")}</span><span className={styles.revision}>{item.state}</span></div>
            <h3>{item.title}</h3><p>{item.rationale}</p>
            <div className={styles.evidence}>Source: {item.subject_type} · <code>{item.subject_id}</code></div>
            {item.suggested_recipient && <div className={styles.evidence}>Suggested recipient: {item.suggested_recipient}</div>}
            {item.suggested_message && <details className={styles.searchResults}><summary>Review suggested message (not sent)</summary><p>{item.suggested_message}</p></details>}
            <details className={styles.searchResults}><summary>Evidence</summary><pre>{JSON.stringify(item.evidence, null, 2)}</pre></details>
            {allowed[item.state].length > 0 && <div className={styles.reviewActions}>
              {allowed[item.state].map((next) => <button key={next} className={next === "dismissed" ? styles.reject : styles.primary} disabled={busyId === item.id} onClick={() => void updateEscalation(item, next)}>{next}</button>)}
            </div>}
            <small className={styles.generated}>Created {dateLabel(item.created_at)} · Updated {dateLabel(item.state_changed_at)}</small>
          </article>;
        })}
      </div>}
    </section>}
    {tab === "priorities" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>Strategic priorities</h2><p>Track the outcomes that matter, link each priority to workspace context and preserve every status transition.</p></div><span>{priorities.length} priorities</span></div>
      <form className={styles.panel} onSubmit={createPriority}>
        <h3>Create a priority</h3>
        <div className={styles.reviewActions}>
          <input aria-label="Priority title" value={priorityTitle} onChange={(e) => setPriorityTitle(e.target.value)} placeholder="Priority or outcome" maxLength={240} required />
          <input aria-label="Target date" type="date" value={priorityTargetDate} onChange={(e) => setPriorityTargetDate(e.target.value)} />
          <select aria-label="Link entity" value={priorityEntityId} onChange={(e) => setPriorityEntityId(e.target.value)}>
            <option value="">Link to a person, account or project (optional)</option>
            {activeEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.entity_type}: {entity.canonical_name}</option>)}
          </select>
        </div>
        <div className={styles.reviewActions}>
          <input aria-label="Priority description" value={priorityDescription} onChange={(e) => setPriorityDescription(e.target.value)} placeholder="Description and intended outcome" maxLength={4000} />
          <button className={styles.primary} type="submit" disabled={busyId === "priority-create" || !priorityTitle.trim()}>{busyId === "priority-create" ? "Creating…" : "Create priority"}</button>
        </div>
      </form>
      {priorities.length === 0 ? <div className={styles.empty}>No strategic priorities yet. Add one above to start tracking its lifecycle.</div> : <div className={styles.list}>
        {priorities.map((item) => {
          const allowed: Record<PriorityStatus, PriorityStatus[]> = {
            proposed: ["active", "dropped"],
            active: ["at_risk", "paused", "achieved", "dropped"],
            at_risk: ["active", "paused", "achieved", "dropped"],
            paused: ["active", "dropped"],
            achieved: [],
            dropped: [],
          };
          return <article className={styles.card} key={item.id}>
            <div className={styles.cardTop}><span className={styles.pill}>{item.status.replaceAll("_", " ")}</span><span className={styles.revision}>Updated {dateLabel(item.updated_at)}</span></div>
            <h3>{item.title}</h3>
            {item.description && <p>{item.description}</p>}
            <div className={styles.evidence}>Target: {dateLabel(item.target_date)} · Context: {item.entity_id ? entityNameById.get(item.entity_id) || "Linked entity" : "Not linked"}</div>
            {allowed[item.status].length > 0 && <div className={styles.reviewActions}>
              <input value={priorityNotes[item.id] || ""} onChange={(e) => setPriorityNotes((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="Optional transition note" />
              {allowed[item.status].map((next) => <button key={next} className={next === "dropped" ? styles.reject : styles.secondary} disabled={busyId === item.id} onClick={() => void transitionPriority(item, next)}>{next.replaceAll("_", " ")}</button>)}
            </div>}
            <div className={styles.reviewActions}><button className={styles.secondary} onClick={() => void togglePriorityEvents(item)}>{priorityEventsOpen === item.id ? "Hide history" : "View status history"}</button></div>
            {priorityEventsOpen === item.id && <div className={styles.searchResults}>
              {(priorityEvents[item.id] || []).length === 0 ? <p className={styles.muted}>No status changes recorded yet.</p> : priorityEvents[item.id].map((event) => <div className={styles.briefingItem} key={event.id}><strong>{event.from_status ? event.from_status.replaceAll("_", " ") : "Created"} → {event.to_status.replaceAll("_", " ")}</strong><small>{event.note || "No transition note"} · {dateLabel(event.created_at)}</small></div>)}
            </div>}
          </article>;
        })}
      </div>}
    </section>}
    {tab === "decisions" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>Decision ledger</h2><p>Review proposed decisions and preserve every change as a new revision.</p></div><span>{decisions.length} decisions</span></div>
      {decisions.length === 0 ? <div className={styles.empty}>No decisions have been extracted yet. Generate meeting notes to populate this ledger.</div> : <div className={styles.list}>{decisions.map((item) => <article className={styles.card} key={item.id}>
        <div className={styles.cardTop}><span className={styles.pill}>{item.status}</span><span className={styles.revision}>Revision {item.current_revision}</span></div>
        <h3>{item.title}</h3><p>{item.decision_text}</p>
        <div className={styles.evidence}>Meeting <code>{item.source_meeting_id || "Not linked"}</code> · {secondsLabel(item.evidence_start_seconds)} · {dateLabel(item.updated_at)}</div>
        {item.entity_id && <div className={styles.evidence}>Context: {entityNameById.get(item.entity_id) || "Linked entity"}</div>}
        <div className={styles.reviewActions}><select value={decisionEntitySelection[item.id] ?? item.entity_id ?? ""} onChange={(e) => setDecisionEntitySelection((current) => ({ ...current, [item.id]: e.target.value }))}><option value="">Link to a person, account or project…</option>{activeEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.entity_type}: {entity.canonical_name}</option>)}</select><button className={styles.secondary} disabled={busyId === item.id || !decisionEntitySelection[item.id] || decisionEntitySelection[item.id] === item.entity_id} onClick={() => void linkDecisionEntity(item)}>Link entity</button></div>
        {decisionLinks.filter((link) => link.superseded_decision_id === item.id).map((link) => <div className={styles.evidence} key={link.id}>Superseded by: {decisionTitleById.get(link.newer_decision_id) || link.newer_decision_id} · {link.change_note}</div>)}
        {decisionLinks.filter((link) => link.newer_decision_id === item.id).map((link) => <div className={styles.evidence} key={link.id}>Supersedes: {decisionTitleById.get(link.superseded_decision_id) || link.superseded_decision_id} · {link.change_note}</div>)}
        <div className={styles.reviewActions}><button className={styles.reject} disabled={busyId === item.id} onClick={() => void deleteMemoryRecord("decision", item.id)}>Delete decision & history</button></div>
        {item.status === "proposed" && <div className={styles.reviewActions}><input value={decisionNotes[item.id] || ""} onChange={(e) => setDecisionNotes((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="Optional review note" /><button className={styles.primary} disabled={busyId === item.id} onClick={() => void updateDecision(item, "accepted")}>Accept</button><button className={styles.reject} disabled={busyId === item.id} onClick={() => void updateDecision(item, "rejected")}>Reject</button></div>}
        {item.status === "accepted" && <>
          <div className={styles.reviewActions}><input value={decisionNotes[item.id] || ""} onChange={(e) => setDecisionNotes((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="Implementation or supersession reason" /><button className={styles.primary} disabled={busyId === item.id} onClick={() => void updateDecision(item, "implemented")}>Mark implemented</button><button className={styles.secondary} disabled={busyId === item.id} onClick={() => void updateDecision(item, "reversed")}>Reverse</button></div>
          <div className={styles.reviewActions}><select value={supersedeSelection[item.id] || ""} onChange={(e) => setSupersedeSelection((current) => ({ ...current, [item.id]: e.target.value }))}><option value="">Supersede an earlier decision…</option>{decisions.filter((candidate) => candidate.id !== item.id && ["accepted", "implemented"].includes(candidate.status)).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}</select><button className={styles.secondary} disabled={busyId === item.id || !supersedeSelection[item.id]} onClick={() => void supersedeDecision(item)}>Supersede selected</button></div>
        </>}
      </article>)}</div>}
      <p className={styles.muted}>Decision revisions are append-only. A stale update is rejected instead of silently overwriting a newer revision.</p>
    </section>}
    {tab === "observations" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>Memory review</h2><p>Confirm extracted observations and optionally attach them to a known person, account or project.</p></div><span>{observations.length} awaiting review</span></div>
      {observations.length === 0 ? <div className={styles.empty}>No observations need review. New meeting notes will appear here.</div> : <div className={styles.list}>{observations.map((item) => <article className={styles.card} key={item.id}>
        <div className={styles.cardTop}><span className={styles.pill}>{item.observation_type.replaceAll("_", " ")}</span><span className={styles.revision}>{dateLabel(item.created_at)}</span></div>
        <textarea className={styles.reviewText} value={observationEdits[item.id] ?? item.content} onChange={(e) => setObservationEdits((current) => ({ ...current, [item.id]: e.target.value }))} rows={3} />
        <div className={styles.evidence}>Meeting <code>{item.source_meeting_id}</code> · {secondsLabel(item.evidence_start_seconds)} · {item.extraction_model || "Model unavailable"}</div>
        {item.entity_id && <div className={styles.evidence}>Suggested entity match: {entityNameById.get(item.entity_id) || "Known entity"} · confirm or change before saving</div>}
        <div className={styles.reviewActions}><select value={observationEntity[item.id] ?? item.entity_id ?? ""} onChange={(e) => setObservationEntity((current) => ({ ...current, [item.id]: e.target.value }))}><option value="">No entity link</option>{activeEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.entity_type}: {entity.canonical_name}</option>)}</select><button className={styles.primary} disabled={busyId === item.id} onClick={() => void reviewObservation(item, "confirmed")}>Confirm</button><button className={styles.secondary} disabled={busyId === item.id || !(observationEdits[item.id] || item.content).trim()} onClick={() => void reviewObservation(item, "corrected")}>Save correction</button><button className={styles.reject} disabled={busyId === item.id} onClick={() => void reviewObservation(item, "rejected")}>Reject</button><button className={styles.reject} disabled={busyId === item.id} onClick={() => void deleteMemoryRecord("observation", item.id)}>Delete</button></div>
      </article>)}</div>}
    </section>}
    {tab === "entities" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>People, accounts & projects</h2><p>Entities are user-controlled. The system does not automatically merge names or invent relationships.</p></div><span>{entities.length} entities</span></div>
      <form className={styles.form} onSubmit={createEntity}><select value={entityType} onChange={(e) => setEntityType(e.target.value as Entity["entity_type"])}><option value="person">Person</option><option value="account">Account</option><option value="project">Project</option><option value="topic">Topic</option></select><input value={entityName} onChange={(e) => setEntityName(e.target.value)} placeholder="Canonical name" maxLength={240} required /><button className={styles.primary} disabled={busyId === "entity-create" || !entityName.trim()}><Plus size={15} /> Add entity</button></form>
      {entities.length === 0 ? <div className={styles.empty}>No entities created yet. Add people, accounts, projects or topics to begin building your memory graph.</div> : <div className={styles.entityGrid}>{entities.map((entity) => <article className={styles.entityCard} key={entity.id}><span className={styles.pill}>{entity.entity_type}</span><h3>{entity.canonical_name}</h3><small>{entity.lifecycle_state}</small>{aliases.filter((alias) => alias.entity_id === entity.id).map((alias) => <small key={alias.id}>Alias: {alias.alias}</small>)}<div className={styles.aliasForm}><input value={aliasInputs[entity.id] || ""} onChange={(e) => setAliasInputs((current) => ({ ...current, [entity.id]: e.target.value }))} placeholder="Add a known alias" maxLength={240} /><button className={styles.secondary} disabled={busyId === entity.id || !(aliasInputs[entity.id] || "").trim()} onClick={() => void createAlias(entity)}>Add alias</button></div><button className={styles.linkButton} disabled={busyId === `prep-${entity.id}`} onClick={() => void prepareForEntity(entity)}>Prepare meeting briefing →</button></article>)}</div>}
      {prepContext && <section className={styles.panel}>
        <div className={styles.panelHead}><Clock3 size={18} /><h2>Meeting preparation: {prepContext.entity.canonical_name}</h2><button className={styles.linkButton} onClick={() => setPrepContext(null)}>Close</button></div>
        <p className={styles.muted}>Context assembled from confirmed observations, active decisions, linked interactions and open commitments. Generated {dateLabel(prepContext.generated_at)}.</p>
        <div className={styles.briefingMetrics}><span><strong>{prepContext.decisions.length}</strong> decisions</span><span><strong>{prepContext.open_commitments.length}</strong> open commitments</span><span><strong>{prepContext.recent_interactions.length}</strong> meetings</span></div>
        {prepContext.decisions.map((decision) => <div className={styles.briefingItem} key={decision.id}><span className={styles.pill}>Decision · {decision.status}</span><strong>{decision.title}</strong><small>{decision.decision_text} · Meeting {decision.source_meeting_id || "not linked"} · {secondsLabel(decision.evidence_start_seconds)}</small></div>)}
        {prepContext.open_commitments.map((commitment) => <div className={styles.briefingItem} key={commitment.id}><span className={styles.pill}>Commitment</span><strong>{commitment.text}</strong><small>{commitment.assignee || "Unassigned"} · {commitment.due_date ? dateLabel(commitment.due_date) : "No due date"}</small></div>)}
        {prepContext.observations.map((observation) => <div className={styles.briefingItem} key={observation.id}><span className={styles.pill}>Memory</span><strong>{observation.content}</strong><small>Meeting {observation.source_meeting_id} · {secondsLabel(observation.evidence_start_seconds)}</small></div>)}
      </section>}
      <div className={styles.relationship}><h3>Connect two entities</h3><form className={styles.form} onSubmit={createRelationship}><select value={relationshipSource} onChange={(e) => setRelationshipSource(e.target.value)} required><option value="">From entity</option>{activeEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.canonical_name}</option>)}</select><input value={relationshipType} onChange={(e) => setRelationshipType(e.target.value)} placeholder="Relationship type" maxLength={100} required /><select value={relationshipTarget} onChange={(e) => setRelationshipTarget(e.target.value)} required><option value="">To entity</option>{activeEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.canonical_name}</option>)}</select><button className={styles.primary} disabled={busyId === "relationship-create" || !relationshipSource || !relationshipTarget || relationshipSource === relationshipTarget}><Plus size={15} /> Add link</button></form></div>
      {relationships.length > 0 && <div className={styles.list}>{relationships.map((rel) => <div className={styles.relationshipRow} key={rel.id}><strong>{entityNameById.get(rel.source_entity_id) || "Entity"}</strong><span>— {rel.relationship_type.replaceAll("_", " ")} →</span><strong>{entityNameById.get(rel.target_entity_id) || "Entity"}</strong><small>{rel.provenance}</small></div>)}</div>}
    </section>}
    {tab === "timeline" && <section className={styles.section}>
      <div className={styles.sectionHead}><div><h2>Interaction timeline</h2><p>Chronological meeting summaries, with source meeting identifiers for traceability.</p></div><span>{timeline.length} entries</span></div>
      {timeline.length === 0 ? <div className={styles.empty}>No meetings have been added to Executive Memory yet.</div> : <div className={styles.list}>{timeline.map((item) => <article className={styles.card} key={item.id}><div className={styles.cardTop}><span className={styles.pill}>Meeting interaction</span><span className={styles.revision}>{dateLabel(item.occurred_at || item.created_at)}</span></div><p>{item.summary}</p><div className={styles.evidence}>Meeting <code>{item.meeting_id}</code></div></article>)}</div>}
    </section>}
    <footer className={styles.footer}><ShieldCheck size={15} /> Owner-private memory · Evidence retained · User review required</footer>
  </main>;
}
