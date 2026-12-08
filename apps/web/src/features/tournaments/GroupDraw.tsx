import { useCallback, useEffect, useState } from "react";
import { balanceTeamsIntoGroups, type DrawnGroup, type GroupDrawResult } from "@torneos/engine";
import { supabase } from "../../lib/supabase";

type Registration = { id: string; team_id: string; strength: number | null; status: string };
type Team = { id: string; name: string; club: string | null };
type Props = { tournamentId: string; canManage: boolean; onSaved?: () => void };

function evaluateGroups(groups: DrawnGroup[], seed: number): GroupDrawResult {
  const clubs = new Map<string, { groupName: string; ids: string[] }[]>();
  for (const group of groups) for (const team of group.teams) {
    const club = team.club?.trim().toLocaleLowerCase();
    if (!club) continue;
    const records = clubs.get(club) ?? [];
    let record = records.find((item) => item.groupName === group.name);
    if (!record) { record = { groupName: group.name, ids: [] }; records.push(record); clubs.set(club, records); }
    record.ids.push(team.id);
  }
  const clubConflicts = [...clubs.entries()].flatMap(([club, records]) => records.filter((item) => item.ids.length > 1).map((item) => ({ club, groupName: item.groupName, teamIds: item.ids })));
  const averages = groups.map((group) => group.averageStrength);
  const mean = averages.reduce((sum, value) => sum + value, 0) / (averages.length || 1);
  const deviation = Math.sqrt(averages.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (averages.length || 1));
  return { seed, groups, clubConflicts, equityIndex: Math.max(0, Math.round(100 - (deviation / 2) * 100)) };
}

export default function GroupDraw({ tournamentId, canManage, onSaved }: Props) {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [draw, setDraw] = useState<GroupDrawResult | null>(null);
  const [groupCount, setGroupCount] = useState(2);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true); setError("");
    const [regResult, teamResult, phaseResult] = await Promise.all([
      supabase.from("registrations").select("id, team_id, strength, status").eq("tournament_id", tournamentId).eq("status", "confirmed").order("created_at"),
      supabase.from("teams").select("id, name, club").order("name"),
      supabase.from("phases").select("id, config, status").eq("tournament_id", tournamentId).eq("kind", "groups").order("position").limit(1).maybeSingle(),
    ]);
    if (regResult.error) setError(regResult.error.message);
    else setRegistrations((regResult.data ?? []) as Registration[]);
    if (teamResult.error) setError(teamResult.error.message);
    else setTeams((teamResult.data ?? []) as Team[]);
    setGroupCount(Math.max(2, Math.ceil((regResult.data?.length ?? 0) / 4)));

    if (phaseResult.data && !phaseResult.error) {
      const groupsResult = await supabase.from("tournament_groups").select("id, name, position").eq("phase_id", phaseResult.data.id).order("position");
      const teamsResult = await supabase.from("group_teams").select("group_id, registration_id, slot").eq("tournament_id", tournamentId).order("slot");
      if (groupsResult.error || teamsResult.error) setError(groupsResult.error?.message ?? teamsResult.error?.message ?? "No se pudo leer el sorteo guardado.");
      else {
        const regs = (regResult.data ?? []) as Registration[];
        const clubTeams = (teamResult.data ?? []) as Team[];
        const drawnGroups = (groupsResult.data ?? []).map((group) => {
          const assigned = (teamsResult.data ?? []).filter((item) => item.group_id === group.id).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
          const members = assigned.flatMap((item) => {
            const registration = regs.find((entry) => entry.id === item.registration_id);
            const team = registration && clubTeams.find((entry) => entry.id === registration.team_id);
            return registration && team ? [{ ...team, strength: registration.strength ?? 3 }] : [];
          });
          const totalStrength = members.reduce((sum, team) => sum + (team.strength ?? 3), 0);
          return { name: group.name, teams: members, totalStrength, averageStrength: totalStrength / (members.length || 1) };
        });
        const config = phaseResult.data.config as { seed?: number } | null;
        setDraw(evaluateGroups(drawnGroups, config?.seed ?? 0));
        setIsSaved(true);
      }
    } else { setDraw(null); setIsSaved(false); }
    setLoading(false);
  }, [tournamentId]);

  useEffect(() => { void refresh(); }, [refresh]);

  function generateDraw() {
    if (registrations.length < 2) { setError("Necesitas al menos dos equipos confirmados para formar grupos."); return; }
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    try {
      const clubTeams = new Map(teams.map((team) => [team.id, team] as const));
      const entrants = registrations.flatMap((registration) => {
        const team = clubTeams.get(registration.team_id);
        return team ? [{ ...team, strength: registration.strength ?? 3 }] : [];
      });
      setDraw(balanceTeamsIntoGroups(entrants, groupCount, seed));
      setIsSaved(false); setError(""); setNotice("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo crear la propuesta de grupos."); }
  }

  function moveTeam(teamId: string, targetGroupName: string) {
    if (!draw || isSaved) return;
    const groups = draw.groups.map((group) => {
      const moved = group.teams.find((team) => team.id === teamId);
      const remaining = group.teams.filter((team) => team.id !== teamId);
      const target = group.name === targetGroupName && moved ? [...group.teams] : group.name === targetGroupName ? [...group.teams, ...draw.groups.flatMap((item) => item.teams.filter((team) => team.id === teamId))] : remaining;
      const totalStrength = target.reduce((sum, team) => sum + (team.strength ?? 3), 0);
      return { ...group, teams: target, totalStrength, averageStrength: totalStrength / (target.length || 1) };
    });
    setDraw(evaluateGroups(groups, draw.seed));
  }

  async function saveDraw() {
    if (!supabase || !draw || !canManage) return;
    if (draw.clubConflicts.length) { setError("Separa los equipos del mismo club antes de confirmar."); return; }
    setSaving(true); setError(""); setNotice("");
    const assignments = draw.groups.flatMap((group) => group.teams.map((team) => ({ registration_id: registrations.find((item) => item.team_id === team.id)?.id, group_name: group.name }))).filter((item) => item.registration_id);
    const { error: saveError } = await supabase.rpc("save_group_draw", {
      p_tournament_id: tournamentId,
      p_seed: draw.seed,
      p_equity_index: draw.equityIndex,
      p_assignments: assignments,
    });
    if (saveError) setError(saveError.code === "PGRST202" ? "Aplica la migración de grupos en Supabase para guardar el sorteo." : saveError.message);
    else { setIsSaved(true); setNotice("Grupos guardados. La semilla quedó registrada para reproducir el sorteo."); onSaved?.(); }
    setSaving(false);
  }

  const totalConfirmed = registrations.length;
  if (loading) return <div className="loading-card">Cargando equipos y sorteo…</div>;
  return (
    <section className="group-draw-workspace">
      <div className="group-draw-intro"><div><p className="eyebrow">FORMATO · FASE DE GRUPOS</p><h2>Equilibra el sorteo.</h2><p>La propuesta reparte niveles de juego y separa clubes. Puedes ajustar equipos antes de confirmar.</p></div><span className="confirmed-count">{totalConfirmed} equipos confirmados</span></div>
      {!canManage && <div className="notice notice-error">Solo un organizador puede crear o modificar grupos.</div>}
      {error && <div className="notice notice-error" role="alert">{error}</div>}{notice && <div className="notice notice-success" role="status">{notice}</div>}
      {totalConfirmed < 2 ? <div className="empty-dashboard compact-empty"><h3>Aún faltan equipos confirmados.</h3><p>Confirma al menos dos equipos para proponer los grupos.</p></div> : <>
        <div className="group-draw-controls"><label>Número de grupos<select value={groupCount} onChange={(event) => { setGroupCount(Number(event.target.value)); setIsSaved(false); }} disabled={isSaved}>{Array.from({ length: Math.min(totalConfirmed - 1, 16) }, (_, index) => index + 2).map((count) => <option key={count} value={count}>{count} grupos · {Math.ceil(totalConfirmed / count)} equipos aprox.</option>)}</select></label><p>Valoramos de 1 a 5 estrellas. Los equipos sin calificación se consideran nivel 3.</p><button className="secondary-button" type="button" onClick={generateDraw} disabled={!canManage || isSaved}>↻ Generar propuesta</button></div>
        {draw && <>
          <div className="draw-scorebar"><span><strong>{draw.equityIndex}</strong><small>Índice de equilibrio</small></span><span><strong>{draw.clubConflicts.length}</strong><small>Conflictos de club</small></span><span className="draw-seed"><strong>{draw.seed}</strong><small>Semilla del sorteo</small></span>{isSaved && <span className="draw-saved">✓ Guardado</span>}</div>
          {!!draw.clubConflicts.length && <div className="notice notice-error">Hay equipos del mismo club juntos: {draw.clubConflicts.map((conflict) => `${conflict.club} · Grupo ${conflict.groupName}`).join("; ")}. Cambia los equipos antes de guardar.</div>}
          <div className="draw-groups">{draw.groups.map((group) => <article className="draw-group" key={group.name}><header><div><span className="draw-group-label">GRUPO</span><h3>{group.name}</h3></div><span className="group-strength">Promedio {group.averageStrength.toFixed(1)} / 5</span></header><div className="draw-team-list">{group.teams.map((team) => <div className="draw-team" key={team.id}><span className="team-mini-badge">{team.name.slice(0, 1).toUpperCase()}</span><div><strong>{team.name}</strong><small>{team.club || "Club independiente"}</small></div><span className="draw-stars" aria-label={`Nivel ${team.strength} de 5`}>{"★".repeat(team.strength ?? 3)}</span>{!isSaved && canManage && <select aria-label={`Mover a otro grupo: ${team.name}`} value={group.name} onChange={(event) => moveTeam(team.id, event.target.value)}>{draw.groups.map((target) => <option key={target.name} value={target.name}>Grupo {target.name}</option>)}</select>}</div>)}</div></article>)}</div>
          {canManage && <div className="draw-actions"><p>{isSaved ? "La asignación quedó guardada. Puedes reabrirla mientras no existan partidos jugados." : "El sorteo no se publica hasta que lo confirmes."}</p>{isSaved ? <button className="secondary-button" type="button" onClick={() => setIsSaved(false)}>Revisar grupos</button> : <button className="primary-button" type="button" disabled={saving || !!draw.clubConflicts.length} onClick={() => void saveDraw()}>{saving ? "Guardando…" : "Confirmar grupos"}<span aria-hidden="true">↗</span></button>}</div>}
        </>}
      </>}
    </section>
  );
}
