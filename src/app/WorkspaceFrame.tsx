"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Activity, BrainCircuit, Check, Clock3, FileAudio, ListMusic, LoaderCircle, LogOut, MapPin, Plug, Sparkles, ShieldCheck, UploadCloud, Menu, X } from "lucide-react";
import { apiConfigured, apiRequest, getFeatureFlags } from "@/lib/api";
import { supabase } from "@/lib/supabase";

type Answer = { answer: string; confidence?: string; citations?: Array<{ meeting_id: string }> };
const navigation = [
  { href: "/", label: "Home", icon: Activity },
  { href: "/new", label: "New meeting", icon: UploadCloud },
  { href: "/prior", label: "Prior meetings", icon: ListMusic },
  { href: "/actions", label: "Actions", icon: Check },
  { href: "/memory", label: "Insights", icon: BrainCircuit },
  { href: "/commitments", label: "Commitments", icon: Check },
  { href: "/delivery", label: "Delivery", icon: Clock3 },
  { href: "/locations", label: "Locations", icon: MapPin },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/privacy", label: "Privacy", icon: ShieldCheck },
  { href: "/profile", label: "Profile", icon: ShieldCheck },
];

export default function WorkspaceFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => { setMenuOpen(false); }, [pathname]);

  useEffect(() => {
    let active = true;
    void supabase?.auth.getSession().then(({ data }) => {
      if (!active) return;
      setEmail(data.session?.user.email || "");
      setToken(data.session?.access_token || "");
    });
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email || "");
      setToken(session?.access_token || "");
    });
    return () => { active = false; subscription?.data.subscription.unsubscribe(); };
  }, []);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || question.trim().length < 3 || busy) return;
    if (!apiConfigured) { setError("The meeting assistant backend is not configured."); return; }
    setBusy(true); setError(""); setAnswer("");
    try {
      const flags = await getFeatureFlags(token);
      if (!flags.meeting_assistant) throw new Error("The meeting assistant is disabled by workspace configuration.");
      const created = await apiRequest<{ job_id: string }>("/api/v1/assistant/jobs", token, {
        method: "POST", body: JSON.stringify({ question: question.trim() }),
      });
      let complete = false;
      for (let attempt = 0; attempt < 180; attempt += 1) {
        await new Promise(resolve => window.setTimeout(resolve, 1500));
        const state = await apiRequest<{ status: string; result?: Answer; error_code?: string }>(`/api/v1/assistant/jobs/${encodeURIComponent(created.job_id)}`, token);
        if (state.status === "succeeded" && state.result) { setAnswer(state.result.answer); complete = true; break; }
        if (state.status === "failed" || state.status === "cancelled") throw new Error(state.error_code || "The assistant could not complete this question.");
      }
      if (!complete) throw new Error("The assistant is still processing. Please retry shortly.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to ask your workspace."); }
    finally { setBusy(false); }
  }

  if (!token) return <>{children}</>;
  return <div className="workspace-frame">
    <header className="workspace-global-header">
      <Link href="/" className="workspace-brand"><span><FileAudio size={18}/></span><strong>Meeting intelligence</strong></Link>
      <div className="workspace-global-user"><span className="workspace-online"><i/> Backend {apiConfigured ? "configured" : "not configured"}</span><span className="workspace-email">{email}</span><button type="button" aria-label="Sign out" onClick={() => void supabase?.auth.signOut()}><LogOut size={16}/></button></div>
    </header>
    <div className="workspace-route-content">{children}</div>
    <aside className="command-center global-command-center" aria-label="Workspace command center">
      <div className="command-center-top"><span><Sparkles size={15}/> Ask your workspace</span><button type="button" className="command-menu-trigger" aria-label={menuOpen ? "Close workspace navigation" : "Open workspace navigation"} aria-expanded={menuOpen} aria-controls="workspace-navigation-menu" onClick={() => setMenuOpen(value => !value)}>{menuOpen ? <X size={18}/> : <Menu size={18}/>}</button></div>
      <nav id="workspace-navigation-menu" className={`workspace-global-nav command-navigation-menu ${menuOpen ? "is-open" : ""}`} aria-label="Workspace navigation" aria-hidden={!menuOpen}>
        <section><h3>Workspace</h3>{navigation.filter(item => ["/","/new","/prior"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17}/><span>{label}</span></Link>)}</section>
        <section><h3>Intelligence</h3>{navigation.filter(item => ["/actions","/memory","/commitments","/delivery","/locations"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17}/><span>{label}</span></Link>)}</section>
        <section><h3>Configuration</h3>{navigation.filter(item => ["/integrations","/privacy","/profile"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17}/><span>{label}</span></Link>)}</section>
      </nav>
  <nav id="workspace-navigation-menu" className={`workspace-global-nav command-navigation-menu ${menuOpen ? "is-open" : ""}`} aria-label="Workspace navigation" aria-hidden={!menuOpen}>
    <section><h3>Workspace</h3>{navigation.filter(item => ["/","/new","/prior"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17}/><span>{label}</span></Link>)}</section>
    <section><h3>Intelligence</h3>{navigation.filter(item => ["/actions","/memory","/commitments","/delivery","/locations"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""}><Icon size={17}/><span>{label}</span></Link>)}</section>
    <section><h3>Configuration</h3>{navigation.filter(item => ["/integrations","/privacy","/profile"].includes(item.href)).map(({href,label,icon:Icon}) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "active" : ""}><Icon size={17}/><span>{label}</span></Link>)}</section>
  </
      <form className="command-form" onSubmit={ask}><input aria-label="Ask a question about your meetings" value={question} onChange={e => {setQuestion(e.target.value);setError("");}} placeholder="Ask anything about your meetings…" /><button className="primary compact" type="submit" disabled={busy || question.trim().length < 3}>{busy ? <LoaderCircle className="spin" size={16}/> : "Ask"}</button></form>
      {error && <p className="command-error" role="alert">{error}</p>}
      {answer && <div className="global-command-answer"><strong>Workspace answer</strong><p>{answer}</p></div>}
    </aside>
    <footer className="workspace-global-footer"><span>MEETING INTELLIGENCE WORKSPACE</span><span>Private by design · Your data stays in your workspace</span></footer>
  </div>;
}
