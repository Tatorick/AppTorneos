import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  computePhaseAdvancement,
  roundRobin,
  singleElimination,
  type StandingMatch,
} from "@torneos/engine";
import { supabase } from "../../lib/supabase";
import GroupDraw from "./GroupDraw";
import {
  resolveRulesetConfig,
  type AdvancementRuleRecord,
  type GroupTeamRecord,
  type MatchRecord,
  type MatchSetRecord,
  type PhaseRecord,
  type RulesetRecord,
  type TournamentGroupRecord,
  type TournamentRecord,
} from "./types";

type RegTeam = { id: string; team_id: string; seed: number | null; team_name: string };

type Props = {
  tournament: TournamentRecord;
  canManage: boolean;
  onDataChanged?: () => void;
};

export default function PhasesAndDraw({ tournament, canManage, onDataChanged }: Props) {
  const [phases, setPhases] = useState<PhaseRecord[]>([]);
  const [rulesets, setRulesets] = useState<RulesetRecord[]>([]);
  const [groups, setGroups] = useState<TournamentGroupRecord[]>([]);
  const [groupTeams, setGroupTeams] = useState<GroupTeamRecord[]>([]);
  const [advRules, setAdvRules] = useState<AdvancementRuleRecord[]>([]);
  const [registrations, setRegistrations] = useState<RegTeam[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [sets, setSets] = useState<MatchSetRecord[]>([]);
  const [doubleRound, setDoubleRound] = useState(false);
  const [includeThirdPlace, setIncludeThirdPlace] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [phaseRes, ruleRes, grpRes, gtRes, advRes, regRes, teamRes, matchRes, setRes] = await Promise.all([
      supabase.from("phases").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("rulesets").select("*").order("name"),
      supabase.from("tournament_groups").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("group_teams").select("*").eq("tournament_id", tournament.id).order("slot"),
      supabase.from("advancement_rules").select("*").eq("tournament_id", tournament.id),
      supabase.from("registrations").select("id, team_id, seed").eq("tournament_id", tournament.id).eq("status", "confirmed").order("created_at"),
      supabase.from("teams").select("id, name"),
      supabase.from("matches").select("*").eq("tournament_id", tournament.id).order("match_number"),
      supabase.from("match_sets").select("*").eq("tournament_id", tournament.id).order("set_number"),
    ]);

    if (phaseRes.error) setError(phaseRes.error.message);
    else setPhases((phaseRes.data ?? []) as PhaseRecord[]);
    setRulesets((ruleRes.data ?? []) as RulesetRecord[]);
    setGroups((grpRes.data ?? []) as TournamentGroupRecord[]);
    setGroupTeams((gtRes.data ?? []) as GroupTeamRecord[]);
    setAdvRules((advRes.data ?? []) as AdvancementRuleRecord[]);
    setMatches((matchRes.data ?? []) as MatchRecord[]);
    setSets((setRes.data ?? []) as MatchSetRecord[]);

    const teamMap = new Map(((teamRes.data ?? []) as Array<{ id: string; name: string }>).map((t) => [t.id, t.name]));
    setRegistrations(
      ((regRes.data ?? []) as Array<{ id: string; team_id: string; seed: number | null }>).map((r) => ({
        ...r,
        team_name: teamMap.get(r.team_id) ?? "Equipo",
      })),
    );
    setLoading(false);
  }, [tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function addPhase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    const kind = String(values.get("kind") ?? "single_elim") as PhaseRecord["kind"];
    const rulesetId = String(values.get("ruleset_id") ?? "") || tournament.default_ruleset_id || null;
    const nextPos = Math.max(0, ...phases.map((p) => p.position)) + 1;
    setSaving(true);
    setError("");
    setNotice("");
    const { error: insErr } = await supabase.from("phases").insert({
      tournament_id: tournament.id,
      name,
      kind,
      position: nextPos,
      ruleset_id: rulesetId,
      config: { includeThirdPlace },
    });
    if (insErr) setError(insErr.message);
    else {
      form.reset();
      setNotice(`Fase "${name}" agregada.`);
      await refresh();
    }
    setSaving(false);
  }

  async function updatePhaseRuleset(phaseId: string, rulesetId: string) {
    if (!supabase || !canManage) return;
    setSaving(true);
    const { error: updErr } = await supabase.from("phases").update({ ruleset_id: rulesetId || null }).eq("id", phaseId);
    if (updErr) setError(updErr.message);
    else {
      setNotice("Reglamento de fase actualizado (las tablas se recalculan automáticamente).");
      await refresh();
    }
    setSaving(false);
  }

  async function addAdvancementRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const fromPhaseId = String(values.get("from_phase_id") ?? "");
    const toPhaseId = String(values.get("to_phase_id") ?? "");
    if (!fromPhaseId || !toPhaseId || fromPhaseId === toPhaseId) {
      setError("Selecciona fases distintas de origen y destino.");
      return;
    }
    const bestNRaw = String(values.get("best_n") ?? "").trim();
    setSaving(true);
    setError("");
    const { error: insErr } = await supabase.from("advancement_rules").insert({
      tournament_id: tournament.id,
      from_phase_id: fromPhaseId,
      from_group_id: String(values.get("from_group_id") ?? "") || null,
      from_position: Number(values.get("from_position") || 1),
      to_phase_id: toPhaseId,
      best_n: bestNRaw ? Number(bestNRaw) : null,
    });
    if (insErr) setError(insErr.message);
    else {
      form.reset();
      setNotice("Regla de clasificación agregada.");
      await refresh();
    }
    setSaving(false);
  }

  async function deleteAdvRule(id: string) {
    if (!supabase || !canManage) return;
    setSaving(true);
    await supabase.from("advancement_rules").delete().eq("id", id);
    await refresh();
    setSaving(false);
  }

  async function generateMatchesForPhase(phase: PhaseRecord, explicitEntrants?: Array<{ id: string; seed?: number }>) {
    if (!supabase || !canManage) return;
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const payload: Array<Record<string, unknown>> = [];
      const rules = resolveRulesetConfig(phase.ruleset_id, rulesets, tournament.default_ruleset_id);

      if (phase.kind === "round_robin") {
        const entrants = explicitEntrants?.map((e) => e.id) ?? registrations.map((r) => r.id);
        if (entrants.length < 2) throw new Error("Se necesitan al menos 2 equipos confirmados.");
        const rr = roundRobin(entrants, { doubleRound });
        for (const item of rr) {
          payload.push({
            id: crypto.randomUUID(),
            round_label: `Jornada ${item.round}`,
            home_slot: { type: "team", registration_id: item.home },
            away_slot: { type: "team", registration_id: item.away },
            home_registration_id: item.home,
            away_registration_id: item.away,
            duration_min: rules.matchDurationMin,
          });
        }
      } else if (phase.kind === "groups") {
        const phaseGroups = groups.filter((g) => g.phase_id === phase.id);
        if (phaseGroups.length === 0) throw new Error("Primero confirma el sorteo de grupos.");
        for (const grp of phaseGroups) {
          const members = groupTeams
            .filter((gt) => gt.group_id === grp.id)
            .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
            .map((gt) => gt.registration_id);
          const rr = roundRobin(members, { doubleRound });
          for (const item of rr) {
            payload.push({
              id: crypto.randomUUID(),
              group_id: grp.id,
              round_label: `Grupo ${grp.name} · J${item.round}`,
              home_slot: { type: "team", registration_id: item.home },
              away_slot: { type: "team", registration_id: item.away },
              home_registration_id: item.home,
              away_registration_id: item.away,
              duration_min: rules.matchDurationMin,
            });
          }
        }
      } else if (phase.kind === "single_elim") {
        const entrants = explicitEntrants?.length
          ? explicitEntrants
          : registrations.map((r, idx) => ({ id: r.id, seed: r.seed ?? idx + 1 }));
        if (entrants.length < 2) throw new Error("Se necesitan al menos 2 equipos para la llave.");
        const useThird = entrants.length >= 4 && includeThirdPlace;
        const bracket = singleElimination(entrants, { includeThirdPlace: useThird });

        const idMap = new Map<string, string>();
        for (const round of bracket.rounds) {
          for (const m of round.matches) idMap.set(m.id, crypto.randomUUID());
        }
        if (bracket.thirdPlaceMatch) idMap.set(bracket.thirdPlaceMatch.id, crypto.randomUUID());

        const toSlotPayload = (slot: (typeof bracket.rounds)[0]["matches"][0]["home"]) => {
          if (slot.type === "team") return { type: "team", registration_id: slot.teamId, seed: slot.seed };
          if (slot.type === "bye") return { type: "bye", seed: slot.seed };
          return { type: slot.type, source_match_id: idMap.get(slot.matchId) };
        };

        const allBracketMatches = [
          ...bracket.rounds.flatMap((r) =>
            r.matches.map((m) => ({
              match: m,
              label:
                r.number === bracket.rounds.length
                  ? "Final"
                  : r.number === bracket.rounds.length - 1
                    ? `Semifinal ${m.position}`
                    : `Ronda ${r.number} · P${m.position}`,
            })),
          ),
          ...(bracket.thirdPlaceMatch ? [{ match: bracket.thirdPlaceMatch, label: "3.er lugar" }] : []),
        ];

        for (const { match: m, label } of allBracketMatches) {
          if (m.status === "bye") continue; // Byes advance automatically into the next round slot
          const resolveInitialReg = (slot: typeof m.home): string | null => {
            if (slot.type === "team") return slot.teamId;
            if (slot.type === "winner_of") {
              const source = bracket.rounds[0].matches.find((item) => item.id === slot.matchId);
              return source?.autoAdvanceTeamId ?? null;
            }
            return null;
          };

          payload.push({
            id: idMap.get(m.id),
            round_label: label,
            home_slot: toSlotPayload(m.home),
            away_slot: toSlotPayload(m.away),
            home_registration_id: resolveInitialReg(m.home),
            away_registration_id: resolveInitialReg(m.away),
            duration_min: rules.matchDurationMin,
          });
        }
      }

      const { data: count, error: rpcErr } = await supabase.rpc("generate_phase_matches", {
        p_phase_id: phase.id,
        p_matches: payload,
      });
      if (rpcErr) throw rpcErr;
      setNotice(`Se generaron ${count} partidos para "${phase.name}".`);
      await refresh();
      onDataChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron generar los partidos.");
    }
    setSaving(false);
  }

  // Preview advancement from a source phase
  const advancementPreviews = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computePhaseAdvancement>>();
    for (const phase of phases) {
      const phaseRules = advRules.filter((r) => r.from_phase_id === phase.id);
      if (phaseRules.length === 0) continue;
      const phaseGroups = groups.filter((g) => g.phase_id === phase.id);
      if (phaseGroups.length === 0) continue;

      const ruleset = resolveRulesetConfig(phase.ruleset_id, rulesets, tournament.default_ruleset_id);
      const inputs = phaseGroups.map((g) => {
        const members = groupTeams
          .filter((gt) => gt.group_id === g.id)
          .map((gt) => {
            const reg = registrations.find((r) => r.id === gt.registration_id);
            return { id: gt.registration_id, name: reg?.team_name ?? "Equipo" };
          });
        const grpMatches: StandingMatch[] = matches
          .filter((m) => m.group_id === g.id && (m.status === "finished" || m.status === "walkover"))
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
          }));
        return { groupId: g.id, groupName: g.name, teams: members, matches: grpMatches };
      });
      try {
        map.set(phase.id, computePhaseAdvancement(inputs, phaseRules.map((r) => ({
          id: r.id,
          fromPhaseId: r.from_phase_id,
          fromGroupId: r.from_group_id,
          fromPosition: r.from_position,
          toPhaseId: r.to_phase_id,
          bestN: r.best_n,
          toSeed: r.to_seed,
        })), ruleset));
      } catch {
        // Ignore preview error while matches are incomplete or invalid
      }
    }
    return map;
  }, [advRules, groupTeams, groups, matches, phases, registrations, rulesets, sets, tournament.default_ruleset_id]);

  async function closeAndAdvancePhase(phase: PhaseRecord) {
    if (!supabase || !canManage) return;
    const preview = advancementPreviews.get(phase.id);
    if (!preview || preview.assignments.length === 0) {
      setError("No hay clasificados calculados para esta fase todavía.");
      return;
    }
    if (preview.unresolvedTies.length > 0 && !window.confirm("Hay empates sin resolver por criterios numéricos. ¿Continuar con el orden actual?")) {
      return;
    }
    setSaving(true);
    setError("");
    await supabase.from("phases").update({ status: "done" }).eq("id", phase.id);

    const byTarget = new Map<string, Array<{ id: string; seed: number }>>();
    for (const a of preview.assignments) {
      const list = byTarget.get(a.toPhaseId) ?? [];
      list.push({ id: a.teamId, seed: a.toSeed });
      byTarget.set(a.toPhaseId, list);
    }
    for (const [targetPhaseId, entrants] of byTarget) {
      const targetPhase = phases.find((p) => p.id === targetPhaseId);
      if (targetPhase) {
        await generateMatchesForPhase(targetPhase, entrants);
      }
    }
    setNotice(`Fase "${phase.name}" cerrada y llaves/fases siguientes generadas.`);
    await refresh();
    setSaving(false);
  }

  if (loading) return <div className="loading-card">Cargando fases y sorteo…</div>;

  return (
    <div className="phases-stack">
      <GroupDraw tournamentId={tournament.id} canManage={canManage} onSaved={() => void refresh()} />

      <section className="panel team-management">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">FASES ENCADENADAS Y PARTIDOS</p>
            <h2>Fases, copas y reglas de clasificación</h2>
          </div>
          <div className="checkbox-row" style={{ margin: 0 }}>
            <label><input type="checkbox" checked={doubleRound} onChange={(e) => setDoubleRound(e.target.checked)} /> Ida y vuelta</label>
            <label><input type="checkbox" checked={includeThirdPlace} onChange={(e) => setIncludeThirdPlace(e.target.checked)} /> Partido 3.º lugar</label>
          </div>
        </div>

        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}

        <div className="phases-list">
          {phases.length === 0 ? <p className="empty-copy">Crea una fase (Grupos, Todos contra todos o Copa/Llave de eliminación directa).</p> : phases.map((phase) => {
            const phaseMatches = matches.filter((m) => m.phase_id === phase.id);
            const preview = advancementPreviews.get(phase.id);
            return (
              <article key={phase.id} className="phase-card">
                <div className="phase-card-head">
                  <div>
                    <span className="status-pill">{phase.kind === "groups" ? "Grupos" : phase.kind === "round_robin" ? "Todos contra todos" : "Eliminación directa"} · {phase.status}</span>
                    <h3>{phase.position}. {phase.name}</h3>
                    <small>{phaseMatches.length} partidos generados</small>
                  </div>
                  <div className="inline-actions">
                    {canManage && (
                      <>
                        <select
                          aria-label={`Reglamento de ${phase.name}`}
                          value={phase.ruleset_id ?? tournament.default_ruleset_id ?? ""}
                          onChange={(e) => void updatePhaseRuleset(phase.id, e.target.value)}
                          disabled={saving}
                        >
                          <option value="">Reglamento del torneo</option>
                          {rulesets.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                        <button className="secondary-button" type="button" disabled={saving} onClick={() => void generateMatchesForPhase(phase)}>
                          {phaseMatches.length ? "Regenerar partidos" : "Generar partidos"}
                        </button>
                        {preview && phase.status !== "done" && (
                          <button className="primary-button compact-btn" type="button" disabled={saving} onClick={() => void closeAndAdvancePhase(phase)}>
                            Cerrar fase y clasificar →
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {preview && preview.assignments.length > 0 && (
                  <div className="advancement-preview">
                    <strong>Vista previa de clasificación:</strong>
                    <div className="adv-chips">
                      {preview.assignments.map((a) => {
                        const target = phases.find((p) => p.id === a.toPhaseId);
                        return (
                          <span key={`${a.ruleId}-${a.teamId}`} className="adv-chip">
                            {a.sourcePosition}º Gr.{a.sourceGroupName}: <b>{a.teamName}</b> → {target?.name ?? "Siguiente fase"} (S{a.toSeed})
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {canManage && (
          <div className="subpanel-grid">
            <form className="player-form" onSubmit={(e) => void addPhase(e)}>
              <h3>Agregar fase o copa (Oro / Plata / Bronce / Playoffs)</h3>
              <div className="form-row">
                <label>Nombre<input name="name" required placeholder="Ej. Copa Oro" /></label>
                <label>Formato
                  <select name="kind" defaultValue="single_elim">
                    <option value="single_elim">Eliminación directa</option>
                    <option value="round_robin">Todos contra todos</option>
                    <option value="groups">Grupos</option>
                  </select>
                </label>
              </div>
              <label>Reglamento de esta fase
                <select name="ruleset_id" defaultValue={tournament.default_ruleset_id ?? ""}>
                  <option value="">Por defecto del torneo</option>
                  {rulesets.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
              <button className="secondary-button" type="submit" disabled={saving} style={{ marginTop: 10 }}>＋ Crear fase</button>
            </form>

            {phases.length >= 2 && (
              <form className="player-form" onSubmit={(e) => void addAdvancementRule(e)}>
                <h3>Regla de clasificación entre fases</h3>
                <div className="form-row">
                  <label>Desde fase
                    <select name="from_phase_id" required>
                      {phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label>Grupo (opcional)
                    <select name="from_group_id" defaultValue="">
                      <option value="">Todos los grupos</option>
                      {groups.map((g) => <option key={g.id} value={g.id}>Grupo {g.name}</option>)}
                    </select>
                  </label>
                </div>
                <div className="form-row">
                  <label>Posición<input name="from_position" type="number" min="1" max="16" defaultValue="1" required /></label>
                  <label>Solo los mejores N (opcional)<input name="best_n" type="number" min="1" max="16" placeholder="Ej. 2 mejores 3º" /></label>
                </div>
                <label>Pasa a fase / copa
                  <select name="to_phase_id" required>
                    {phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <button className="secondary-button" type="submit" disabled={saving} style={{ marginTop: 10 }}>＋ Agregar regla</button>

                {advRules.length > 0 && (
                  <ul className="roster-list" style={{ marginTop: 12 }}>
                    {advRules.map((rule) => {
                      const fromP = phases.find((p) => p.id === rule.from_phase_id)?.name ?? "?";
                      const toP = phases.find((p) => p.id === rule.to_phase_id)?.name ?? "?";
                      const grp = groups.find((g) => g.id === rule.from_group_id)?.name;
                      return (
                        <li key={rule.id}>
                          <span>{fromP} · {grp ? `Grupo ${grp}` : "Todos"} · Puesto {rule.from_position}{rule.best_n ? ` (Mejores ${rule.best_n})` : ""} → <strong>{toP}</strong></span>
                          <button className="remove-player" type="button" onClick={() => void deleteAdvRule(rule.id)}>×</button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </form>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
