"use client";

import Link from "next/link";
import { Activity, BrainCircuit, Check, Clock3, FileAudio, Headphones, ListMusic, LogOut, MapPin, ShieldCheck, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";

type WorkspaceSidebarProps = { email: string };

export function WorkspaceSidebar({ email }: WorkspaceSidebarProps) {
  return (
    <aside className="sidebar">
      <div className="side-brand"><div className="brand-mark small"><FileAudio size={19} /></div><span>Meeting workspace</span></div>
      <div className="workspace-label">WORKSPACE</div>
      <a className="nav-item active" href="#top"><Activity size={17} /> Overview</a>
      <div className="workspace-label">CAPTURE</div>
      <a className="nav-item" href="#recordings"><ListMusic size={17} /> My recordings</a>
      <a className="nav-item" href="#upload"><Headphones size={17} /> Transcribe</a>
      <div className="workspace-label">INTELLIGENCE</div>
      <a className="nav-item" href="#ask"><Sparkles size={17} /> Ask meetings</a>
      <Link className="nav-item" href="/commitments"><Check size={17} /> Commitment ledger</Link>
      <Link className="nav-item" href="/memory"><BrainCircuit size={17} /> Executive memory</Link>
      <Link className="nav-item" href="/delivery"><Clock3 size={17} /> Promise to delivery</Link>
      <Link className="nav-item" href="/locations"><MapPin size={17} /> Location intelligence</Link>
      <div className="workspace-label">PREFERENCES</div>
      <Link className="nav-item" href="/privacy"><ShieldCheck size={17} /> Privacy centre</Link>
      <div className="sidebar-bottom">
        <div className="secure-label"><ShieldCheck size={15} /> Private workspace</div>
        <div className="user-row">
          <div className="avatar">{email?.[0]?.toUpperCase() || "U"}</div>
          <div className="user-meta"><strong>{email}</strong><span>Personal account</span></div>
          <button className="icon-button" aria-label="Sign out" onClick={() => void supabase?.auth.signOut()}><LogOut size={16} /></button>
        </div>
      </div>
    </aside>
  );
}

type WorkspaceHeaderProps = { email: string; apiConfigured: boolean };
export function WorkspaceHeader({ email, apiConfigured }: WorkspaceHeaderProps) {
  return (
    <header className="topbar">
      <div><p className="eyebrow">YOUR WORKSPACE</p><h1>Meeting intelligence</h1></div>
      <div className="topbar-right">
        <span className="status-pill"><span /> Backend {apiConfigured ? "configured" : "not configured"}</span>
        <div className="avatar">{email?.[0]?.toUpperCase() || "U"}</div>
      </div>
    </header>
  );
}
