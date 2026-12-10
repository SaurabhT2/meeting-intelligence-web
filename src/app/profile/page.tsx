"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";

export default function ProfileSettingsPage() {
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void supabase?.auth.getUser().then(({ data, error: authError }) => {
      if (!active) return;
      if (authError) setError(authError.message);
      else setValue(String(data.user?.user_metadata?.custom_vocabulary || ""));
      setLoading(false);
    }).catch((cause) => {
      if (active) { setError(cause instanceof Error ? cause.message : "Profile could not be loaded."); setLoading(false); }
    });
    return () => { active = false; };
  }, []);

  async function save() {
    if (!supabase) return;
    setSaving(true); setMessage(""); setError("");
    try {
      const { error: updateError } = await supabase.auth.updateUser({ data: { custom_vocabulary: value.trim() } });
      if (updateError) throw updateError;
      setMessage("Profile preferences saved. This vocabulary will be used for future meeting transcriptions.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Profile preferences could not be saved.");
    } finally { setSaving(false); }
  }

  return <main className="profile-settings-page">
    <Link className="profile-back" href="/"><ArrowLeft size={16}/> Back to workspace</Link>
    <header><span className="eyebrow">ACCOUNT PREFERENCES</span><h1>Profile settings</h1><p>Set personal defaults used across your Meeting Intelligence workspace.</p></header>
    <section className="panel profile-settings-panel">
      <div className="panel-heading"><div><span className="panel-icon"><UserRound/></span><div><h3>Custom vocabulary</h3><p>Names, acronyms, product terms and technical vocabulary that help improve transcription accuracy.</p></div></div></div>
      {loading ? <p>Loading profile…</p> : <>
        <div className="field"><label htmlFor="profile-vocabulary">Vocabulary and terms</label><textarea id="profile-vocabulary" rows={5} maxLength={2000} value={value} onChange={event => setValue(event.target.value)} placeholder="e.g. product names, team names, acronyms…" /><small>Up to 2,000 characters. Stored in your authenticated profile metadata.</small></div>
        <button className="primary compact" type="button" onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save profile preferences"}</button>
      </>}
      {message && <p className="success-text"><CheckCircle2 size={16}/> {message}</p>}
      {error && <p className="error-text"><CircleAlert size={16}/> {error}</p>}
    </section>
  </main>;
}
