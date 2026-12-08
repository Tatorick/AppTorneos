import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import CoachPortal from "./features/tournaments/CoachPortal";
import Dashboard from "./features/tournaments/Dashboard";
import PublicTournamentView from "./features/tournaments/PublicTournamentView";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const coachToken = params.get("coach")?.trim();
  const publicSlug = params.get("torneo")?.trim();
  const initialTv = params.get("tv") === "1";

  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured && !coachToken && !publicSlug);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supabase || coachToken || publicSlug) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setLoading(false); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [coachToken, publicSlug]);

  if (coachToken) return <CoachPortal token={coachToken} />;
  if (publicSlug) return <PublicTournamentView slug={publicSlug} initialTv={initialTv} />;

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setSaving(true); setError(""); setNotice("");
    const result = mode === "signin"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    if (result.error) setError(result.error.message);
    else if (mode === "signup" && !result.data.session) setNotice("Revisa tu correo para confirmar la cuenta y luego inicia sesión.");
    setSaving(false);
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
  }

  if (!isSupabaseConfigured) {
    return <main className="auth-shell"><Brand /><section className="auth-card setup-card"><p className="eyebrow"><span className="eyebrow-dot" /> CONFIGURACIÓN DEL PROYECTO</p><h1>Conecta tu<br /><span>cancha.</span></h1><p>El acceso al espacio de organización se habilita al conectar Supabase.</p><ol><li>Crea un proyecto de Supabase.</li><li>Copia <code>apps/web/.env.example</code> a <code>apps/web/.env.local</code>.</li><li>Completa la URL y la clave pública del proyecto.</li><li>Aplica las migraciones incluidas en <code>supabase/migrations</code>.</li></ol></section></main>;
  }
  if (loading) return <main className="auth-shell"><Brand /><div className="loading-card">Preparando tu espacio…</div></main>;
  if (session) return <Dashboard userId={session.user.id} email={session.user.email ?? ""} onSignOut={signOut} />;

  return (
    <main className="auth-shell">
      <Brand />
      <section className="auth-card">
        <p className="eyebrow"><span className="eyebrow-dot" /> {mode === "signin" ? "BIENVENIDO DE VUELTA" : "CREA TU ACCESO"}</p>
        <h1>{mode === "signin" ? <>El torneo<br /><span>comienza aquí.</span></> : <>Organiza tu<br /><span>próxima copa.</span></>}</h1>
        <p className="section-description">Accede a tu espacio de organización y gestiona tus torneos.</p>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}
        <form className="form-stack" onSubmit={(event) => void submitAuth(event)}>
          <label>Correo electrónico<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tu@club.com" /></label>
          <label>Contraseña<input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 8 caracteres" /></label>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? "Un momento…" : mode === "signin" ? "Iniciar sesión" : "Crear cuenta"}<span aria-hidden="true">↗</span></button>
        </form>
        <button className="switch-auth" type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }}>{mode === "signin" ? "¿Primera vez? Crea una cuenta" : "Ya tengo cuenta. Iniciar sesión"}</button>
      </section>
    </main>
  );
}

function Brand() {
  return <header className="topbar auth-topbar"><a className="wordmark" href="#inicio" aria-label="Cancha, inicio"><span className="brand-mark">C</span><span>cancha<span className="wordmark-period">.</span></span></a><span className="topbar-note">GESTIÓN DE TORNEOS</span></header>;
}
