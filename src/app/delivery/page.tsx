"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CircleAlert, Clock3, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { apiConfigured, apiRequest } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import styles from "./delivery.module.css";

type DeliveryBucket = {
  total: number;
  delivered_on_time: number;
  delivered_late: number;
  delivered_without_due_date: number;
  open_overdue: number;
  open_not_yet_due: number;
  open_without_due_date: number;
  dropped: number;
  carried_forward: number;
  on_time_rate: number | null;
  delivery_rate: number | null;
  average_days_late: number | null;
  average_days_to_close: number | null;
};
type DeliveryReport = {
  generated_at: string;
  window_days: number;
  overall: DeliveryBucket;
  by_assignee: Array<DeliveryBucket & { assignee: string; needs_attention: boolean }>;
  repeatedly_carried_forward: Array<{ commitment_id: string; carry_forward_depth: number }>;
};

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}
function percent(value: number | null) {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}
function number(value: number | null) {
  return value === null ? "—" : value.toFixed(1);
}

export default function PromiseDeliveryPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const [windowDays, setWindowDays] = useState(90);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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
    if (!token) { setReport(null); return; }
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest<DeliveryReport>(`/api/v1/memory/promise-delivery?window_days=${windowDays}`, token);
      setReport(result);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [token, windowDays]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [token, load]);

  if (!authReady) return <main className={styles.center}><LoaderCircle className={styles.spin} /> Checking your session…</main>;
  if (!session) return <main className={styles.center}><section className={styles.authCard}><ShieldCheck size={28} /><h1>Sign in to view delivery</h1><p>Promise-to-delivery analytics are private and tied to your Meeting Workspace account.</p>{!isSupabaseConfigured && <p className={styles.authWarning}>Supabase authentication is not configured in this environment.</p>}<Link href="/" className={styles.primaryLink}>Go to sign in</Link></section></main>;

  const overall = report?.overall;
  return <main className={styles.page}>
    <header className={styles.header}>
      <div><Link href="/" className={styles.back}><ArrowLeft size={15} /> Workspace</Link><p className={styles.eyebrow}>EXECUTIVE FOLLOW-THROUGH</p><h1>Promise to delivery</h1><p className={styles.subtitle}>Measure confirmed commitments against actual delivery, including lateness and repeated carry-forward.</p></div>
      <div className={styles.controls}><label htmlFor="delivery-window">Reporting window</label><select id="delivery-window" value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 180 days</option><option value={365}>Last 365 days</option></select><button className={styles.refresh} onClick={() => void load()} disabled={loading}><RefreshCw size={15} className={loading ? styles.spin : ""} /> Refresh</button></div>
    </header>
    {!apiConfigured && <div className={styles.alert}>Backend API is not configured. Set NEXT_PUBLIC_API_BASE_URL to connect analytics.</div>}
    {error && <div className={styles.error}><CircleAlert size={16} />{error}</div>}
    {loading && !report ? <div className={styles.empty}><LoaderCircle className={styles.spin} /> Loading delivery analytics…</div> : report && <>
      <section className={styles.summary}>
        <div><span>Confirmed commitments</span><strong>{overall?.total ?? 0}</strong></div>
        <div><span>On-time delivery</span><strong>{percent(overall?.on_time_rate ?? null)}</strong></div>
        <div><span>Delivery rate</span><strong>{percent(overall?.delivery_rate ?? null)}</strong></div>
        <div><span>Open overdue</span><strong>{overall?.open_overdue ?? 0}</strong></div>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHead}><Clock3 size={18} /><h2>Delivery outcome</h2><span>Last {report.window_days} days</span></div>
        <div className={styles.metrics}>
          <div><span>Delivered on time</span><strong>{report.overall.delivered_on_time}</strong></div>
          <div><span>Delivered late</span><strong>{report.overall.delivered_late}</strong></div>
          <div><span>Delivered without due date</span><strong>{report.overall.delivered_without_due_date}</strong></div>
          <div><span>Open not yet due</span><strong>{report.overall.open_not_yet_due}</strong></div>
          <div><span>Open without due date</span><strong>{report.overall.open_without_due_date}</strong></div>
          <div><span>Dropped</span><strong>{report.overall.dropped}</strong></div>
          <div><span>Carried forward</span><strong>{report.overall.carried_forward}</strong></div>
          <div><span>Average days late</span><strong>{number(report.overall.average_days_late)}</strong></div>
        </div>
        <p className={styles.note}>Only confirmed commitments count as promises. Carried-forward commitments are represented by their latest active successor to avoid double counting.</p>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHead}><h2>Delivery by owner</h2><span>{report.by_assignee.length} owners</span></div>
        {report.by_assignee.length === 0 ? <div className={styles.empty}>No confirmed commitments in this reporting window.</div> : <div className={styles.tableWrap}><table><thead><tr><th>Owner</th><th>Total</th><th>On time</th><th>Late</th><th>Overdue</th><th>Carry-forward</th><th>Delivery rate</th></tr></thead><tbody>
          {report.by_assignee.map((item) => <tr key={item.assignee}><td><strong>{item.assignee}</strong>{item.needs_attention && <span className={styles.warning}>Needs attention</span>}</td><td>{item.total}</td><td>{item.delivered_on_time}</td><td>{item.delivered_late}</td><td>{item.open_overdue}</td><td>{item.carried_forward}</td><td>{percent(item.delivery_rate)}</td></tr>)}
        </tbody></table></div>}
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHead}><h2>Repeatedly carried forward</h2><span>{report.repeatedly_carried_forward.length} open commitments</span></div>
        {report.repeatedly_carried_forward.length === 0 ? <div className={styles.empty}>No open commitments have been carried forward repeatedly.</div> : report.repeatedly_carried_forward.map((item) => <div className={styles.lineage} key={item.commitment_id}><span>Commitment <code>{item.commitment_id}</code></span><strong>{item.carry_forward_depth} prior carry-forwards</strong></div>)}
      </section>
      <footer className={styles.footer}>Calculated from owner-scoped confirmed commitments · Updated {new Date(report.generated_at).toLocaleString()}</footer>
    </>}
  </main>;
}
