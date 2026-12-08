import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";

type Team = { id: string; name: string; club: string | null; city: string | null };
type Registration = { id: string; team_id: string; status: string; strength: number | null };
type Player = { id: string; registration_id: string; full_name: string; jersey_number: number; position: string | null; is_captain: boolean; is_libero: boolean };

type Props = { tournamentId: string; organizationId: string; canManage: boolean; maxPlayers: number };

const positions = [
  ["setter", "Armadora"],
  ["outside", "Punta"],
  ["opposite", "Opuesta"],
  ["middle", "Central"],
  ["libero", "Líbero"],
] as const;

export default function TeamManagement({ tournamentId, organizationId, canManage, maxPlayers }: Props) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [openRoster, setOpenRoster] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [teamResult, registrationResult] = await Promise.all([
      supabase.from("teams").select("id, name, club, city").eq("org_id", organizationId).order("name"),
      supabase.from("registrations").select("id, team_id, status, strength").eq("tournament_id", tournamentId).order("created_at"),
    ]);
    if (teamResult.error) setError(teamResult.error.message);
    else setTeams((teamResult.data ?? []) as Team[]);
    if (registrationResult.error) setError(registrationResult.error.message);
    else setRegistrations((registrationResult.data ?? []) as Registration[]);

    if (canManage && !registrationResult.error) {
      const registrationIds = (registrationResult.data ?? []).map((item) => item.id);
      if (registrationIds.length) {
        const playerResult = await supabase.from("registration_players")
          .select("id, registration_id, full_name, jersey_number, position, is_captain, is_libero")
          .eq("tournament_id", tournamentId).in("registration_id", registrationIds).order("jersey_number");
        if (playerResult.error) setError(playerResult.error.message);
        else setPlayers((playerResult.data ?? []) as Player[]);
      } else setPlayers([]);
    } else setPlayers([]);
    setLoading(false);
  }, [canManage, organizationId, tournamentId]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function registerTeam(event: FormEvent<HTMLFormElement>, existingTeamId?: string) {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    setSaving(true); setError(""); setNotice("");
    const { data, error: rpcError } = await supabase.rpc("register_team_to_tournament", {
      p_tournament_id: tournamentId,
      p_team_id: existingTeamId ?? null,
      p_name: name || null,
      p_club: String(values.get("club") ?? "").trim() || null,
      p_city: String(values.get("city") ?? "").trim() || null,
      p_coach_name: String(values.get("coach_name") ?? "").trim() || null,
      p_strength: 3,
    });
    if (rpcError) setError(rpcError.code === "PGRST202" ? "Aplica primero la migración de gestión de equipos y roles en Supabase." : rpcError.message);
    else {
      form.reset();
      setNotice(existingTeamId ? "Equipo inscrito al torneo." : "Equipo creado e inscrito al torneo.");
      await refresh();
    }
    setSaving(false);
  }

  async function rateTeam(registration: Registration, strength: number) {
    if (!supabase || !canManage) return;
    setSaving(true); setError(""); setNotice("");
    const { error: updateError } = await supabase.from("registrations").update({ strength }).eq("id", registration.id);
    if (updateError) setError(updateError.message);
    else {
      setRegistrations((items) => items.map((item) => item.id === registration.id ? { ...item, strength } : item));
      setNotice(`Nivel de ${teams.find((team) => team.id === registration.team_id)?.name ?? "equipo"} actualizado.`);
    }
    setSaving(false);
  }

  async function addPlayer(event: FormEvent<HTMLFormElement>, registrationId: string) {
    event.preventDefault();
    if (!supabase) return;
    if (players.filter((player) => player.registration_id === registrationId).length >= maxPlayers) {
      setError(`La plantilla llegó al máximo de ${maxPlayers} integrantes.`);
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    const number = Number(values.get("jersey_number"));
    setSaving(true); setError(""); setNotice("");
    const { error: insertError } = await supabase.from("registration_players").insert({
      registration_id: registrationId,
      tournament_id: tournamentId,
      full_name: String(values.get("full_name") ?? "").trim(),
      jersey_number: number,
      position: String(values.get("position") ?? "") || null,
      is_captain: values.get("is_captain") === "on",
      is_libero: values.get("is_libero") === "on",
      birth_date: String(values.get("birth_date") ?? "") || null,
    });
    if (insertError) setError(insertError.code === "23505" ? "Ese número de camiseta ya está ocupado en esta plantilla." : insertError.message);
    else {
      form.reset();
      setNotice("Integrante agregada a la plantilla.");
      await refresh();
    }
    setSaving(false);
  }

  async function removePlayer(player: Player) {
    if (!supabase || !window.confirm(`¿Retirar a ${player.full_name} de esta plantilla?`)) return;
    setSaving(true); setError(""); setNotice("");
    const { error: deleteError } = await supabase.from("registration_players").delete().eq("id", player.id);
    if (deleteError) setError(deleteError.message);
    else { setNotice("Integrante retirada de la plantilla."); await refresh(); }
    setSaving(false);
  }

  const registeredIds = new Set(registrations.map((registration) => registration.team_id));
  const availableTeams = teams.filter((team) => !registeredIds.has(team.id));

  return (
    <section className="panel team-management">
      <div className="panel-heading">
        <div><p className="eyebrow">INSCRIPCIONES</p><h2>Equipos y plantillas</h2></div>
        <span className="count-badge">{registrations.length}</span>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {loading ? <p className="empty-copy">Cargando equipos…</p> : (
        <>
          <div className="registered-teams">
            {registrations.length === 0 ? <p className="empty-copy">Aún no hay equipos inscritos en este torneo.</p> : registrations.map((registration) => {
              const team = teams.find((item) => item.id === registration.team_id);
              const roster = players.filter((player) => player.registration_id === registration.id);
              const expanded = openRoster === registration.id;
              return (
                <article className="registered-team" key={registration.id}>
                  <div className="registered-team-top">
                    <button className="registered-team-heading" type="button" onClick={() => setOpenRoster(expanded ? "" : registration.id)} aria-expanded={expanded}>
                      <span className="tournament-icon">{team?.name.slice(0, 1).toUpperCase() ?? "V"}</span>
                      <span className="registered-team-name"><strong>{team?.name ?? "Equipo"}</strong><small>{team?.club || team?.city || "Sin club registrado"}</small></span>
                      <span className="team-roster-count">{canManage ? `${roster.length}/${maxPlayers} integrantes` : "Inscrito"}</span>
                      <span className="step-arrow" aria-hidden="true">{expanded ? "−" : "+"}</span>
                    </button>
                    {canManage && <div className="strength-rating" aria-label={`Nivel de ${team?.name ?? "equipo"}`}><small>NIVEL {registration.strength ?? "—"}</small><div>{[1, 2, 3, 4, 5].map((value) => <button className={value <= (registration.strength ?? 0) ? "is-filled" : ""} key={value} type="button" aria-label={`Asignar nivel ${value} de 5`} aria-pressed={registration.strength === value} disabled={saving} onClick={() => void rateTeam(registration, value)}>{value <= (registration.strength ?? 0) ? "★" : "☆"}</button>)}</div></div>}
                  </div>
                  {expanded && canManage && (
                    <div className="roster-content">
                      <ul className="roster-list">
                        {roster.length === 0 ? <li className="roster-empty">Sin integrantes cargadas todavía.</li> : roster.map((player) => (
                          <li key={player.id}><span className="jersey-number">{player.jersey_number}</span><span className="player-name">{player.full_name}{player.is_captain && <b>CAP.</b>}{player.is_libero && <b>L</b>}</span><small>{positions.find(([value]) => value === player.position)?.[1] ?? "Puesto pendiente"}</small><button className="remove-player" type="button" disabled={saving} aria-label={`Retirar a ${player.full_name}`} onClick={() => void removePlayer(player)}>×</button></li>
                        ))}
                      </ul>
                      <form className="player-form" onSubmit={(event) => void addPlayer(event, registration.id)}>
                        <h3>Plantilla · máximo {maxPlayers}</h3>
                        <div className="form-row"><label>Nombre<input name="full_name" required maxLength={120} /></label><label>Camiseta<input name="jersey_number" type="number" min="1" max="99" required /></label></div>
                        <div className="form-row"><label>Puesto<select name="position" defaultValue=""><option value="">Seleccionar</option>{positions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Fecha de nacimiento<input name="birth_date" type="date" /></label></div>
                        <div className="checkbox-row"><label><input type="checkbox" name="is_captain" /> Capitana</label><label><input type="checkbox" name="is_libero" /> Líbero</label></div>
                        {roster.length < maxPlayers ? <button className="secondary-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Agregar integrante"}</button> : <p className="inline-note">Llegaron al máximo del torneo. Puedes editar ese límite en la configuración.</p>}
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {canManage && (
            <div className="registration-actions">
              {availableTeams.length > 0 && <form className="form-stack existing-team-form" onSubmit={(event) => {
                const form = event.currentTarget;
                const teamId = String(new FormData(form).get("team_id") ?? "");
                if (teamId) void registerTeam(event, teamId);
                else event.preventDefault();
              }}>
                <h3>Inscribir equipo existente</h3>
                <div className="form-row"><label>Equipo<select name="team_id" required defaultValue=""><option value="" disabled>Seleccionar equipo</option>{availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label><button className="secondary-button" type="submit" disabled={saving}>Inscribir</button></div>
              </form>}
              <form className="form-stack new-team-form" onSubmit={(event) => void registerTeam(event)}>
                <h3>Crear e inscribir equipo</h3>
                <div className="form-row"><label>Nombre del equipo<input name="name" required maxLength={120} placeholder="Voley Club" /></label><label>Club<input name="club" placeholder="Club deportivo" /></label></div>
                <div className="form-row"><label>Ciudad<input name="city" placeholder="Quito" /></label><label>Entrenador/a<input name="coach_name" placeholder="Nombre del entrenador" /></label></div>
                <button className="secondary-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Crear e inscribir"}</button>
              </form>
            </div>
          )}
        </>
      )}
    </section>
  );
}
