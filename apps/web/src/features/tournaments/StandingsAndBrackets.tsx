import { useCallback, useEffect, useMemo, useState } from "react";
import { calculateStandings, type StandingMatch, type TeamStanding } from "@torneos/engine";
import { t } from "../../i18n";
import { supabase } from "../../lib/supabase";
import {
  resolveRulesetConfig,
  type GroupTeamRecord,
  type MatchRecord,
  type MatchSetRecord,
  type PhaseRecord,
  type RulesetRecord,
  type TournamentGroupRecord,
  type TournamentRecord,
} from "./types";

type Props = { tournament: TournamentRecord };

export default function StandingsAndBrackets({ tournament }: Props) {
  const [phases, setPhases] = useState<PhaseRecord[]>([]);
  const [groups, setGroups] = useState<TournamentGroupRecord[]>([]);
  const [groupTeams, setGroupTeams] = useState<GroupTeamRecord[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [sets, setSets] = useState<MatchSetRecord[]>([]);
  const [rulesets, setRulesets] = useState<RulesetRecord[]>([]);
  const [teamNames, setTeamNames] = useState<Map<string, string>>(new Map());
  const [allRegIds, setAllRegIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [phaseRes, grpRes, gtRes, matchRes, setRes, ruleRes, regRes, teamRes] = await Promise.all([
      supabase.from("phases").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("tournament_groups").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("group_teams").select("*").eq("tournament_id", tournament.id).order("slot"),
      supabase.from("matches").select("*").eq("tournament_id", tournament.id).order("match_number"),
      supabase.from("match_sets").select("*").eq("tournament_id", tournament.id).order("set_number"),
      supabase.from("rulesets").select("*").order("name"),
      supabase.from("registrations").select("id, team_id").eq("tournament_id", tournament.id).eq("status", "confirmed"),
      supabase.from("teams").select("id, name"),
    ]);

    setPhases((phaseRes.data ?? []) as PhaseRecord[]);
    setGroups((grpRes.data ?? []) as TournamentGroupRecord[]);
    setGroupTeams((gtRes.data ?? []) as GroupTeamRecord[]);
    setMatches((matchRes.data ?? []) as MatchRecord[]);
    setSets((setRes.data ?? []) as MatchSetRecord[]);
    setRulesets((ruleRes.data ?? []) as RulesetRecord[]);

    const tMap = new Map(((teamRes.data ?? []) as Array<{ id: string; name: string }>).map((t) => [t.id, t.name]));
    const regMap = new Map<string, string>();
    const ids: string[] = [];
    for (const r of (regRes.data ?? []) as Array<{ id: string; team_id: string }>) {
      regMap.set(r.id, tMap.get(r.team_id) ?? "Equipo");
      ids.push(r.id);
    }
    setTeamNames(regMap);
    setAllRegIds(ids);
    setLoading(false);
  }, [tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toStandingMatches = useCallback(
    (sourceMatches: MatchRecord[]): StandingMatch[] =>
      sourceMatches
        .filter((m) => (m.status === "finished" || m.status === "walkover") && m.home_registration_id && m.away_registration_id)
        .map((m) => ({
          id: m.id,
          homeTeamId: m.home_registration_id!,
          awayTeamId: m.away_registration_id!,
          resultType: m.result_type === "normal" ? "played" : m.result_type,
          winnerTeamId: m.winner_registration_id ?? undefined,
          sets: sets
            .filter((s) => s.match_id === m.id)
            .sort((a, b) => a.set_number - b.set_number)
            .map((s) => ({ home: s.home_points, away: s.away_points })),
        })),
    [sets],
  );

  const tables = useMemo(() => {
    const out: Array<{ title: string; rows: TeamStanding[] }> = [];
    for (const phase of phases) {
      const rules = resolveRulesetConfig(phase.ruleset_id, rulesets, tournament.default_ruleset_id);
      if (phase.kind === "groups") {
        const phaseGroups = groups.filter((g) => g.phase_id === phase.id);
        for (const grp of phaseGroups) {
          const members = groupTeams
            .filter((gt) => gt.group_id === grp.id)
            .map((gt) => ({ id: gt.registration_id, name: teamNames.get(gt.registration_id) ?? "Equipo" }));
          if (members.length === 0) continue;
          const grpMatches = toStandingMatches(matches.filter((m) => m.group_id === grp.id));
          try {
            out.push({ title: `${phase.name} · Grupo ${grp.name}`, rows: calculateStandings(members, grpMatches, rules) });
          } catch {
            // Skip invalid/incomplete calculation
          }
        }
      } else if (phase.kind === "round_robin") {
        const phaseMatches = matches.filter((m) => m.phase_id === phase.id);
        const participantIds = new Set<string>();
        for (const m of phaseMatches) {
          if (m.home_registration_id) participantIds.add(m.home_registration_id);
          if (m.away_registration_id) participantIds.add(m.away_registration_id);
        }
        const ids = participantIds.size ? [...participantIds] : allRegIds;
        const members = ids.map((id) => ({ id, name: teamNames.get(id) ?? "Equipo" }));
        if (members.length > 0) {
          try {
            out.push({ title: phase.name, rows: calculateStandings(members, toStandingMatches(phaseMatches), rules) });
          } catch {
            // Skip
          }
        }
      }
    }
    return out;
  }, [allRegIds, groupTeams, groups, matches, phases, rulesets, teamNames, toStandingMatches, tournament.default_ruleset_id]);

  const bracketPhases = phases.filter((p) => p.kind === "single_elim");

  if (loading) return <div className="loading-card">Calculando tablas y llaves…</div>;

  return (
    <div className="standings-stack">
      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">CÁLCULO AUTOMÁTICO FIVB</p><h2>Tablas de posiciones</h2></div>
        </div>
        {tables.length === 0 ? <p className="empty-copy">No hay grupos o fases round-robin con partidos todavía.</p> : tables.map((table) => (
          <div key={table.title} className="standings-table-block">
            <h3>{table.title}</h3>
            <div className="table-scroll">
              <table className="standings-table">
                <thead>
                  <tr>
                    <th>#</th><th>Equipo</th><th>PJ</th><th>PG</th><th>PP</th><th>Pts</th><th>Sets</th><th>Puntos</th><th>Criterio</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.teamId}>
                      <td><strong>{row.position}</strong></td>
                      <td>{row.teamName}</td>
                      <td>{row.matchesPlayed}</td>
                      <td>{row.matchesWon}</td>
                      <td>{row.matchesLost}</td>
                      <td><strong>{row.matchPoints}</strong></td>
                      <td>{row.setsWon}-{row.setsLost}</td>
                      <td>{row.pointsWon}-{row.pointsLost}</td>
                      <td><small>{row.decidedBy ? t(`tiebreakers.${row.decidedBy}`, row.decidedBy) : "Empate"}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      {bracketPhases.map((phase) => {
        const phaseMatches = matches.filter((m) => m.phase_id === phase.id);
        return (
          <section key={phase.id} className="panel team-management">
            <div className="panel-heading">
              <div><p className="eyebrow">ELIMINACIÓN DIRECTA</p><h2>{phase.name}</h2></div>
            </div>
            <div className="bracket-grid">
              {phaseMatches.length === 0 ? <p className="empty-copy">Genera los partidos de esta llave en "Fases y sorteo".</p> : phaseMatches.map((m) => {
                const home = m.home_registration_id ? teamNames.get(m.home_registration_id) ?? "Por definir" : "Por definir";
                const away = m.away_registration_id ? teamNames.get(m.away_registration_id) ?? "Por definir" : "Por definir";
                const mSets = sets.filter((s) => s.match_id === m.id).sort((a, b) => a.set_number - b.set_number);
                return (
                  <article key={m.id} className="bracket-card">
                    <header><span>#{m.match_number} · {m.round_label || "Cruce"}</span><span>{m.status}</span></header>
                    <div className={`bracket-team${m.winner_registration_id && m.winner_registration_id === m.home_registration_id ? " is-winner" : ""}`}>
                      <span>{home}</span>
                      <strong>{mSets.map((s) => s.home_points).join(" · ")}</strong>
                    </div>
                    <div className={`bracket-team${m.winner_registration_id && m.winner_registration_id === m.away_registration_id ? " is-winner" : ""}`}>
                      <span>{away}</span>
                      <strong>{mSets.map((s) => s.away_points).join(" · ")}</strong>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
