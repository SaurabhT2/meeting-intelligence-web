"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCheck, ListChecks, Target } from "lucide-react";
import { apiRequest, type MyActionsDashboard, type WorkspaceActionItem } from "@/lib/api";

type Briefing = {
  summary: {
    pending_decisions: number;
    open_commitments: number;
    overdue_commitments: number;
    due_soon_commitments: number;
    observations_to_review: number;
    recent_interactions: number;
  };
};

type Risk = { risk_type: string; severity: string; title: string; subject_type: string | null; subject_id: string | null; meeting_ids: string[] };
type RiskReview = { source_key: string; state: "dismissed" | "resolved" };

type Props = { token: string };

export default function HomeIntelligence({ token }: Props) {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [actions, setActions] = useState<WorkspaceActionItem[] | null>(null);
  const [risks, setRisks] = useState<Risk[] | null>(null);
  const [riskReviews, setRiskReviews] = useState<RiskReview[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<Briefing>("/api/v1/memory/briefing?period=week", token),
      apiRequest<MyActionsDashboard>("/api/v1/workflows/my-actions", token),
      apiRequest<{ risks: Risk[] }>("/api/v1/memory/risks?min_severity=low", token),
      apiRequest<RiskReview[]>("/api/v1/memory/risk-reviews?limit=500", token).catch(() => []),
    ]).then(([briefingData, actionData, riskData, reviewData]) => {
      if (!active) return;
      setBriefing(briefingData);
      setActions(actionData.items);
      setRisks(riskData.risks);
      setRiskReviews(reviewData);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [token]);

  const openActions = actions?.filter((item) => item.status === "open").length ?? null;
  const activeRisks = useMemo(() => {
    if (!risks) return null;
    const reviewed = new Map(riskReviews.map((item) => [item.source_key, item.state]));
    return risks.filter((risk) => {
      const key = [risk.risk_type, risk.subject_type || "workspace", risk.subject_id || risk.meeting_ids.join(",")].join(":");
      return !reviewed.has(key);
    }).length;
  }, [risks, riskReviews]);

  const cards = [
    { label: "Decisions", value: briefing?.summary.pending_decisions, detail: "Awaiting decision", href: "/memory", icon: CheckCheck, tone: "blue" },
    { label: "Commitments", value: briefing?.summary.open_commitments, detail: "Open commitments", href: "/commitments", icon: Target, tone: "violet" },
    { label: "Actions", value: openActions, detail: "Open action items", href: "/actions", icon: ListChecks, tone: "teal" },
    { label: "Risks", value: activeRisks, detail: "Unresolved signals", href: "/memory", icon: AlertTriangle, tone: "amber" },
  ];

  return <section className="home-intelligence" aria-labelledby="home-intelligence-title">
    <div className="home-intelligence-heading">
      <div><span className="home-section-eyebrow">WORKSPACE OVERVIEW</span><h2 id="home-intelligence-title">Workspace intelligence</h2><p>What needs attention across your meetings.</p></div>
    </div>
    {failed ? <div className="home-intelligence-state" role="status">Workspace intelligence is temporarily unavailable. Please refresh to try again.</div> :
      <div className="home-intelligence-grid">
        {cards.map(({ label, value, detail, href, icon: Icon, tone }) => <Link href={href} className="home-intelligence-card" key={label}>
          <div className={`home-intelligence-icon ${tone}`}><Icon size={19}/></div>
          <div className="home-intelligence-copy"><span>{label}</span><strong>{value === undefined || value === null ? "—" : value.toLocaleString()}</strong><small>{detail}</small></div>
          <ArrowUpRight className="home-intelligence-arrow" size={17}/>
        </Link>)}
      </div>}
  </section>;
}
