"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, BrainCircuit, Check, Clock3, FileAudio, Headphones, ListMusic, LogOut, MapPin, Menu, ShieldCheck, Sparkles, X, Plug, UploadCloud, type LucideIcon } from "lucide-react";
import { supabase } from "@/lib/supabase";

type WorkspaceSidebarProps = { email: string };
export function WorkspaceSidebar({ email }: WorkspaceSidebarProps) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <button className="mobile-nav-toggle" type="button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? <X size={19} /> : <Menu size={19} />}</button>
    {open && <button className="mobile-nav-backdrop" type="button" aria-label="Close navigation" onClick={close} />}
    <aside className={"sidebar " + (open ? "sidebar-open" : "")}>
      <div className="side-brand"><div className="brand-mark small"><FileAudio size={19} /></div><span>Meeting workspace</span></div>
      <div className="workspace-label">WORKSPACE</div><Link className="nav-item" href="/" onClick={close}><Activity size={17} /> Home</Link>
      <div className="workspace-label">CAPTURE</div><Link className="nav-item" href="/new" onClick={close}><Headphones size={17} /> New meeting</Link><Link className="nav-item" href="/prior" onClick={close}><ListMusic size={17} /> Prior meetings</Link>
      <div className="workspace-label">INTELLIGENCE</div><Link className="nav-item" href="/actions" onClick={close}><Check size={17} /> Actions</Link><Link className="nav-item" href="/memory" onClick={close}><BrainCircuit size={17} /> Insights</Link>
      <div className="workspace-label">TOOLS</div><Link className="nav-item" href="/commitments" onClick={close}><Check size={17} /> Commitment ledger</Link><Link className="nav-item" href="/delivery" onClick={close}><Clock3 size={17} /> Promise to delivery</Link><Link className="nav-item" href="/locations" onClick={close}><MapPin size={17} /> Location intelligence</Link>
      <div className="workspace-label">SETTINGS</div><Link className="nav-item" href="/privacy" onClick={close}><ShieldCheck size={17} /> Privacy & settings</Link>
      <div className="sidebar-bottom"><div className="secure-label"><ShieldCheck size={15} /> Private workspace</div><div className="user-row"><div className="avatar">{email?.[0]?.toUpperCase() || "U"}</div><div className="user-meta"><strong>{email}</strong><span>Personal account</span></div><button className="icon-button" aria-label="Sign out" onClick={() => void supabase?.auth.signOut()}><LogOut size={16} /></button></div></div>
    </aside>
  </>;
}

type WorkspaceHeaderProps = { email: string; apiConfigured: boolean };
export function WorkspaceHeader({ email, apiConfigured }: WorkspaceHeaderProps) {
  return <header className="topbar"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Meeting intelligence</h1></div><div className="topbar-right"><Link className="header-link" href="/integrations"><Plug size={15} /> Integrations</Link><span className="status-pill"><span /> Backend {apiConfigured ? "configured" : "not configured"}</span><div className="avatar">{email?.[0]?.toUpperCase() || "U"}</div></div></header>;
}

type EngagementCardsProps = { children: React.ReactNode; className?: string };
export function EngagementCards({ children, className = "" }: EngagementCardsProps) {
  return <div className={"engagement-cards " + className}>{children}</div>;
}

type WorkflowLaunchCardProps = { href: string; label: "New" | "Prior"; icon: LucideIcon };
export function WorkflowLaunchCard({ href, label, icon: Icon }: WorkflowLaunchCardProps) {
  return <Link className="home-launch-card" href={href}><span>{label}</span><Icon size={24} aria-hidden="true" /></Link>;
}

type CommandCenterProps = { question: string; onQuestionChange: (value: string) => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void; disabled: boolean; busy: boolean; error?: string };
export function CommandCenter({ question, onQuestionChange, onSubmit, disabled, busy, error }: CommandCenterProps) {
  const [expanded, setExpanded] = useState(false);
  return <aside className={"command-center " + (expanded ? "command-center-expanded" : "")} aria-label="Workspace command center">
    <div className="command-center-top"><span><Sparkles size={15} /> Ask your workspace</span><button type="button" className="icon-button" aria-label={expanded ? "Collapse command center" : "Expand command center"} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? <X size={16} /> : <Menu size={16} />}</button></div>
    {expanded && <nav className="command-nav" aria-label="Workspace navigation"><Link href="/actions">Actions</Link><Link href="/memory">Insights</Link><Link href="/commitments">Commitment Ledger</Link><Link href="/delivery">Promise to Delivery</Link><Link href="/locations">Location Intelligence</Link><Link href="/profile">Profile settings</Link><Link href="/privacy">Privacy &amp; Settings</Link></nav>}
    <form className="command-form" onSubmit={onSubmit}><input aria-label="Ask a question about your meetings" value={question} onChange={event => onQuestionChange(event.target.value)} placeholder="Ask anything about your meetings…" /><button className="primary compact" type="submit" disabled={disabled}>{busy ? "Thinking…" : "Ask"}</button></form>{error && <p className="command-error" role="alert">{error}</p>}
  </aside>;
}
