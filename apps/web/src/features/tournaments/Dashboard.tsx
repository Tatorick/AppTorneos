import { useEffect, useState, type FormEvent } from "react";
import { t } from "../../i18n";
import { supabase } from "../../lib/supabase";
import OrganizationMembers from "../auth/OrganizationMembers";
import AuditAndSettings from "./AuditAndSettings";
import AwardsAndExports from "./AwardsAndExports";
import PhasesAndDraw from "./PhasesAndDraw";
import ScheduleManager from "./ScheduleManager";
import ScoringDesk from "./ScoringDesk";
import StandingsAndBrackets from "./StandingsAndBrackets";
import TeamManagement from "./TeamManagement";
import TournamentWizard, { type TournamentCreated } from "./TournamentWizard";
import type { TournamentRecord } from "./types";

type Organization = { id: string; name: string; slug: string; role: string };
type Tournament = TournamentRecord;
type Props = { userId: string; email: string; onSignOut: () => Promise<void> };
type TournamentTab = "summary" | "teams" | "phases" | "schedule" | "scoring" | "standings" | "awards" | "settings";

function slugify(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function statusName(status: string): string {
  return t(`statuses.${status}`, status);
}

export default function Dashboard({ userId, email, onSignOut }: Props) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [selectedTournamentId, setSelectedTournamentId] = useState("");
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOrg, setSavingOrg] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TournamentTab>("summary");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function loadOrganizations() {
      if (!supabase) return;
      setLoading(true);
      const { data, error: queryError } = await supabase.from("memberships")
        .select("org_id, role, organizations(id, name, slug)").eq("user_id", userId);
      if (!active) return;
      if (queryError) setError(queryError.message);
      else {
        const items = (data ?? []).flatMap((row) => {
          const org = row.organizations as unknown as { id: string; name: string; slug: string } | null;
          return org ? [{ ...org, role: row.role }] : [];
        });
        setOrganizations(items);
        setSelectedOrgId((current) => current || items[0]?.id || "");
      }
      setLoading(false);
    }
    void loadOrganizations();
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    let active = true;
    async function loadTournaments() {
      if (!supabase || !selectedOrgId) { setTournaments([]); return; }
      const { data, error: queryError } = await supabase.from("tournaments")
        .select("*")
        .eq("org_id", selectedOrgId).order("created_at", { ascending: false });
      if (!active) return;
      if (queryError) setError(queryError.message);
      else setTournaments((data ?? []) as Tournament[]);
    }
    void loadTournaments();
    return () => { active = false; };
  }, [selectedOrgId]);

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    const slug = slugify(String(values.get("slug") ?? name));
    setSavingOrg(true); setError(""); setNotice("");
    const { data, error: rpcError } = await supabase.rpc("create_organization", { p_name: name, p_slug: slug });
    if (rpcError) setError(rpcError.message);
    else {
      const org = data as { id: string; name: string; slug: string };
      setOrganizations((items) => [...items, { ...org, role: "owner" }]);
      setSelectedOrgId(org.id);
      setNotice("Organización creada. Ahora puedes configurar tu primer torneo.");
    }
    setSavingOrg(false);
  }

  function onTournamentCreated(tournament: TournamentCreated) {
    setTournaments((items) => [tournament, ...items]);
    setSelectedTournamentId(tournament.id);
    setActiveTab("summary");
    setWizardOpen(false);
    setNotice("Torneo creado en borrador.");
  }

  function onTournamentUpdated(updated: Tournament) {
    setTournaments((items) => items.map((item) => (item.id === updated.id ? updated : item)));
  }

  const currentOrg = organizations.find((org) => org.id === selectedOrgId);
  const selectedTournament = tournaments.find((tournament) => tournament.id === selectedTournamentId);
  const canManage = currentOrg?.role === "owner" || currentOrg?.role === "organizer";
  const canScore = canManage || currentOrg?.role === "scorer";

  return (
    <main className="workspace-shell">
      <header className="topbar">
        <a className="wordmark" href="#inicio" aria-label="Cancha, inicio"><span className="brand-mark">C</span><span>cancha<span className="wordmark-period">.</span></span></a>
        <div className="account-actions"><span className="account-email">{email}</span><button className="text-button" onClick={() => void onSignOut()}>Cerrar sesión</button></div>
      </header>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {loading ? <div className="loading-card">Cargando tu espacio…</div> : organizations.length === 0 ? (
        <section className="onboarding-card">
          <p className="eyebrow"><span className="eyebrow-dot" /> PRIMER PASO</p>
          <h1>Tu organización<br /><span>empieza aquí.</span></h1>
          <p className="section-description">Crea el espacio de tu club u organización para guardar torneos y equipos.</p>
          <form className="form-stack" onSubmit={(event) => void createOrganization(event)}>
            <label>Nombre de la organización<input name="name" required maxLength={100} placeholder="Club Voleibol Quito" /></label>
            <label>Enlace corto<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="club-voleibol-quito" /></label>
            <button className="primary-button" type="submit" disabled={savingOrg}>{savingOrg ? "Creando…" : "Crear organización"}<span aria-hidden="true">↗</span></button>
          </form>
        </section>
      ) : (
        <>
          <section className="dashboard-topline">
            <div><p className="eyebrow"><span className="eyebrow-dot" /> ESPACIO DE ORGANIZACIÓN</p><h1>{selectedTournament ? selectedTournament.name : "Tus torneos"}</h1><p className="dashboard-subtitle">{selectedTournament ? `${selectedTournament.category} · ${selectedTournament.gender === "F" ? "Femenino" : selectedTournament.gender === "M" ? "Masculino" : "Mixto"}` : `${currentOrg?.name ?? "Organización"} · Administra tus competencias desde aquí.`}</p></div>
            <div className="dashboard-actions"><label className="org-picker">Organización<select value={selectedOrgId} onChange={(event) => { setSelectedOrgId(event.target.value); setSelectedTournamentId(""); }}>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>{canManage && <button className="primary-button new-tournament-button" type="button" onClick={() => setWizardOpen(true)}>＋ Nuevo torneo</button>}</div>
          </section>

          {!selectedTournament ? (
            <section className="dashboard-content">
              {tournaments.length === 0 ? <div className="empty-dashboard"><div className="empty-illustration">V</div><h2>Tu calendario comienza aquí.</h2><p>Crea el torneo y define sedes, canchas, cupos y fechas de inscripción.</p>{canManage && <button className="primary-button" type="button" onClick={() => setWizardOpen(true)}>Crear primer torneo <span aria-hidden="true">↗</span></button>}</div> : (
                <div className="tournament-cards">{tournaments.map((tournament) => {
                  const settings = tournament.settings as { venues?: { name: string; courts: number }[] } | null;
                  const courtCount = settings?.venues?.reduce((sum, venue) => sum + Number(venue.courts), 0) ?? 0;
                  return <button className="dashboard-tournament-card" key={tournament.id} type="button" onClick={() => { setSelectedTournamentId(tournament.id); setActiveTab("summary"); }}>
                    <div className="tournament-card-top"><span className="tournament-icon">{tournament.name.slice(0, 1).toUpperCase()}</span><span className="status-pill">{statusName(tournament.status)}</span></div>
                    <h2>{tournament.name}</h2><p>{tournament.category} · {tournament.gender === "F" ? "Femenino" : tournament.gender === "M" ? "Masculino" : "Mixto"}</p>
                    <div className="tournament-card-meta"><span>{settings?.venues?.length ?? 0} sedes</span><span>{courtCount} canchas</span><span>{tournament.start_date || "Fecha por definir"}</span></div>
                    <span className="card-open">Abrir torneo <b>↗</b></span>
                  </button>;
                })}</div>
              )}
              {currentOrg && <OrganizationMembers organizationId={currentOrg.id} role={currentOrg.role} />}
            </section>
          ) : (
            <section className="tournament-workspace">
              <button className="back-to-dashboard" type="button" onClick={() => setSelectedTournamentId("")}>← Todos los torneos</button>
              <nav className="tournament-tabs" aria-label="Secciones del torneo">
                <button className={activeTab === "summary" ? "active" : ""} onClick={() => setActiveTab("summary")}>Resumen</button>
                <button className={activeTab === "teams" ? "active" : ""} onClick={() => setActiveTab("teams")}>Equipos</button>
                <button className={activeTab === "phases" ? "active" : ""} onClick={() => setActiveTab("phases")}>Fases y sorteo</button>
                <button className={activeTab === "schedule" ? "active" : ""} onClick={() => setActiveTab("schedule")}>Calendario</button>
                <button className={activeTab === "scoring" ? "active" : ""} onClick={() => setActiveTab("scoring")}>Mesa de control</button>
                <button className={activeTab === "standings" ? "active" : ""} onClick={() => setActiveTab("standings")}>Tablas y llaves</button>
                <button className={activeTab === "awards" ? "active" : ""} onClick={() => setActiveTab("awards")}>Premios y exportar</button>
                <button className={activeTab === "settings" ? "active" : ""} onClick={() => setActiveTab("settings")}>Auditoría y ajustes</button>
              </nav>
              {activeTab === "summary" && <TournamentSummary tournament={selectedTournament} onGoTeams={() => setActiveTab("teams")} onGoScoring={() => setActiveTab("scoring")} />}
              {activeTab === "teams" && <TeamManagement tournament={selectedTournament} organizationId={selectedOrgId} canManage={canManage} maxPlayers={Number((selectedTournament.settings as { registration?: { maxPlayersPerTeam?: number } } | null)?.registration?.maxPlayersPerTeam ?? 12)} />}
              {activeTab === "phases" && <PhasesAndDraw tournament={selectedTournament} canManage={canManage} />}
              {activeTab === "schedule" && <ScheduleManager tournament={selectedTournament} canManage={canManage} />}
              {activeTab === "scoring" && <ScoringDesk tournament={selectedTournament} canScore={canScore} canManage={canManage} />}
              {activeTab === "standings" && <StandingsAndBrackets tournament={selectedTournament} />}
              {activeTab === "awards" && <AwardsAndExports tournament={selectedTournament} canManage={canManage} />}
              {activeTab === "settings" && <AuditAndSettings tournament={selectedTournament} organizationId={selectedOrgId} canManage={canManage} onUpdated={onTournamentUpdated} />}
              {currentOrg && <OrganizationMembers organizationId={currentOrg.id} role={currentOrg.role} />}
            </section>
          )}
        </>
      )}
      {wizardOpen && currentOrg && <TournamentWizard organizationId={currentOrg.id} existingTournaments={tournaments} onClose={() => setWizardOpen(false)} onCreated={onTournamentCreated} />}
    </main>
  );
}

function TournamentSummary({ tournament, onGoTeams, onGoScoring }: { tournament: Tournament; onGoTeams: () => void; onGoScoring: () => void }) {
  const settings = tournament.settings as { venues?: { name: string; city: string; address: string; courts: number }[]; registration?: { maxTeams?: number; maxPlayersPerTeam?: number; closesAt?: string | null; rosterEditDeadline?: string | null; fee?: number; allowOnlineRegistration?: boolean } } | null;
  const venues = settings?.venues ?? [];
  const registration = settings?.registration;
  return <>
    <div className="tournament-summary-hero"><div><p className="eyebrow">CONFIGURACIÓN DEL TORNEO</p><h2>{tournament.name}</h2><p>{tournament.category} · {tournament.start_date || "Fechas por definir"}</p></div><span className="status-pill">{statusName(tournament.status)}</span></div>
    <div className="summary-metrics"><article><small>SEDES</small><strong>{venues.length}</strong></article><article><small>CANCHAS</small><strong>{venues.reduce((sum, venue) => sum + venue.courts, 0)}</strong></article><article><small>CUPO DE EQUIPOS</small><strong>{registration?.maxTeams ?? "Sin cupo"}</strong></article><article><small>PLANTILLA</small><strong>Hasta {registration?.maxPlayersPerTeam ?? 12}</strong></article></div>
    <div className="summary-panels"><section className="panel summary-panel"><div className="panel-heading"><div><p className="eyebrow">INFRAESTRUCTURA</p><h3>Sedes y canchas</h3></div></div>{venues.map((venue, index) => <div className="summary-venue" key={`${venue.name}-${index}`}><span className="venue-mini-icon">{index + 1}</span><div><strong>{venue.name}</strong><small>{venue.city || "Ciudad por definir"}{venue.address ? ` · ${venue.address}` : ""}</small></div><b>{venue.courts} canchas</b></div>)}</section>
      <section className="panel summary-panel"><p className="eyebrow">INSCRIPCIÓN Y OPERACIÓN</p><h3>{registration?.allowOnlineRegistration ? "Enlace para entrenadores" : "Alta manual"}</h3><p>{registration?.allowOnlineRegistration ? "Los equipos podrán registrarse, subir comprobantes y editar su plantilla hasta la fecha límite." : "El organizador cargará los equipos y sus plantillas."}</p><div className="summary-deadline"><span>Edición de plantillas</span><strong>{registration?.rosterEditDeadline ? new Date(registration.rosterEditDeadline).toLocaleString() : "Fecha límite por definir"}</strong></div><div className="summary-deadline"><span>Cuota por equipo</span><strong>{registration?.fee ? `$${registration.fee.toFixed(2)}` : "Por definir"}</strong></div><div className="inline-actions" style={{ marginTop: 9 }}><button className="secondary-button" type="button" onClick={onGoTeams}>Ir a equipos →</button><button className="secondary-button" type="button" onClick={onGoScoring}>Mesa de control →</button></div></section></div>
  </>;
}
