import { useCallback, useEffect, useMemo, useState } from "react";
import {
  calculateStandings,
  proposeIdealTeam,
  rankMatchAwards,
  type AwardPosition,
  type MatchAwardRecord,
  type StandingMatch,
} from "@torneos/engine";
import { t } from "../../i18n";
import {
  downloadPrefilledScoresheetsPdf,
  downloadReportPdf,
  downloadShareImagePng,
  exportTournamentExcel,
  makeQrDataUrl,
  type ScoresheetMatchData,
} from "../../lib/exporters";
import { supabase } from "../../lib/supabase";
import {
  resolveRulesetConfig,
  type CourtRecord,
  type GroupTeamRecord,
  type MatchRecord,
  type MatchSetRecord,
  type PhaseRecord,
  type RulesetRecord,
  type TournamentGroupRecord,
  type TournamentRecord,
} from "./types";

type Props = { tournament: TournamentRecord; canManage: boolean };

type PlayerRow = {
  id: string;
  registration_id: string;
  full_name: string;
  jersey_number: number | null;
  is_captain: boolean;
  is_libero: boolean;
};

type TournamentAwardRow = { id: string; award: string; player_id: string; note: string | null; is_manual_override: boolean };

const finalAwardSlots: Array<{ key: string; label: string; pos: AwardPosition }> = [
  { key: "mvp", label: "MVP del torneo", pos: "mvp" },
  { key: "best_setter", label: "Mejor armadora", pos: "setter" },
  { key: "best_outside_1", label: "Mejor punta 1", pos: "outside" },
  { key: "best_outside_2", label: "Mejor punta 2", pos: "outside" },
  { key: "best_middle_1", label: "Mejor central 1", pos: "middle" },
  { key: "best_middle_2", label: "Mejor central 2", pos: "middle" },
  { key: "best_opposite", label: "Mejor opuesta", pos: "opposite" },
  { key: "best_libero", label: "Mejor líbero", pos: "libero" },
];

export default function AwardsAndExports({ tournament, canManage }: Props) {
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [regToTeam, setRegToTeam] = useState<Map<string, { id: string; name: string; club: string; city: string; country: string; coach: string; status: string; paymentStatus: string }>>(new Map());
  const [matchAwards, setMatchAwards] = useState<MatchAwardRecord[]>([]);
  const [savedAwards, setSavedAwards] = useState<TournamentAwardRow[]>([]);
  const [selectedAwards, setSelectedAwards] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [sets, setSets] = useState<MatchSetRecord[]>([]);
  const [courts, setCourts] = useState<CourtRecord[]>([]);
  const [phases, setPhases] = useState<PhaseRecord[]>([]);
  const [groups, setGroups] = useState<TournamentGroupRecord[]>([]);
  const [groupTeams, setGroupTeams] = useState<GroupTeamRecord[]>([]);
  const [rulesets, setRulesets] = useState<RulesetRecord[]>([]);
  const [publicQr, setPublicQr] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const publicUrl = `${window.location.origin}${window.location.pathname}?torneo=${tournament.slug || tournament.id}`;

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [regRes, teamRes, plRes, maRes, taRes, matchRes, setRes, courtRes, phaseRes, grpRes, gtRes, ruleRes] = await Promise.all([
      supabase.from("registrations").select("id, team_id, status, payment_status").eq("tournament_id", tournament.id),
      supabase.from("teams").select("id, name, club, city, country, coach_name"),
      canManage
        ? supabase.from("registration_players").select("id, registration_id, full_name, jersey_number, is_captain, is_libero").eq("tournament_id", tournament.id)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("match_awards").select("match_id, position, player_id").eq("tournament_id", tournament.id),
      supabase.from("tournament_awards").select("*").eq("tournament_id", tournament.id),
      supabase.from("matches").select("*").eq("tournament_id", tournament.id).order("match_number"),
      supabase.from("match_sets").select("*").eq("tournament_id", tournament.id).order("set_number"),
      supabase.from("courts").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("phases").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("tournament_groups").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("group_teams").select("*").eq("tournament_id", tournament.id).order("slot"),
      supabase.from("rulesets").select("*").order("name"),
    ]);

    const tMap = new Map(((teamRes.data ?? []) as Array<{ id: string; name: string; club: string | null; city: string | null; country: string | null; coach_name: string | null }>).map((tm) => [tm.id, tm]));
    const rMap = new Map<string, { id: string; name: string; club: string; city: string; country: string; coach: string; status: string; paymentStatus: string }>();
    for (const r of (regRes.data ?? []) as Array<{ id: string; team_id: string; status: string; payment_status: string }>) {
      const tm = tMap.get(r.team_id);
      rMap.set(r.id, {
        id: r.id,
        name: tm?.name ?? "Equipo",
        club: tm?.club ?? "",
        city: tm?.city ?? "",
        country: tm?.country ?? "",
        coach: tm?.coach_name ?? "",
        status: r.status,
        paymentStatus: r.payment_status,
      });
    }
    setRegToTeam(rMap);

    const pRows = (plRes.data ?? []) as PlayerRow[];
    setPlayers(pRows);
    const pMap = new Map(pRows.map((p) => [p.id, p]));

    const maRecords: MatchAwardRecord[] = ((maRes.data ?? []) as Array<{ match_id: string; position: AwardPosition; player_id: string }>).flatMap((row) => {
      const pl = pMap.get(row.player_id);
      const tm = pl ? rMap.get(pl.registration_id) : undefined;
      if (!pl || !tm) return [];
      return [{
        matchId: row.match_id,
        position: row.position,
        playerId: pl.id,
        playerName: pl.full_name,
        teamId: tm.id,
        teamName: tm.name,
      }];
    });
    setMatchAwards(maRecords);

    const taRows = (taRes.data ?? []) as TournamentAwardRow[];
    setSavedAwards(taRows);
    const initSel: Record<string, string> = {};
    for (const row of taRows) initSel[row.award] = row.player_id;
    setSelectedAwards(initSel);

    setMatches((matchRes.data ?? []) as MatchRecord[]);
    setSets((setRes.data ?? []) as MatchSetRecord[]);
    setCourts((courtRes.data ?? []) as CourtRecord[]);
    setPhases((phaseRes.data ?? []) as PhaseRecord[]);
    setGroups((grpRes.data ?? []) as TournamentGroupRecord[]);
    setGroupTeams((gtRes.data ?? []) as GroupTeamRecord[]);
    setRulesets((ruleRes.data ?? []) as RulesetRecord[]);

    setPublicQr(await makeQrDataUrl(publicUrl));
    setLoading(false);
  }, [canManage, publicUrl, tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rankedByPos = useMemo(() => rankMatchAwards(matchAwards), [matchAwards]);
  const idealProposal = useMemo(() => proposeIdealTeam(matchAwards), [matchAwards]);

  function applyIdealProposal() {
    setSelectedAwards({
      mvp: idealProposal.mvp?.playerId ?? "",
      best_setter: idealProposal.setter?.playerId ?? "",
      best_outside_1: idealProposal.outsides[0]?.playerId ?? "",
      best_outside_2: idealProposal.outsides[1]?.playerId ?? "",
      best_middle_1: idealProposal.middles[0]?.playerId ?? "",
      best_middle_2: idealProposal.middles[1]?.playerId ?? "",
      best_opposite: idealProposal.opposite?.playerId ?? "",
      best_libero: idealProposal.libero?.playerId ?? "",
    });
  }

  async function saveTournamentAwards() {
    if (!supabase || !canManage) return;
    setSaving(true);
    setError("");
    await supabase.from("tournament_awards").delete().eq("tournament_id", tournament.id);
    const rows = Object.entries(selectedAwards)
      .filter(([, playerId]) => Boolean(playerId))
      .map(([award, player_id]) => ({
        tournament_id: tournament.id,
        award,
        player_id,
        is_manual_override: false,
      }));
    if (rows.length > 0) {
      const { error: insErr } = await supabase.from("tournament_awards").insert(rows);
      if (insErr) {
        setError(insErr.message);
        setSaving(false);
        return;
      }
    }
    setNotice("Premios del torneo y Equipo Ideal guardados.");
    await refresh();
    setSaving(false);
  }

  function buildStandingsExport() {
    const out: Array<{ groupName: string; rows: ReturnType<typeof calculateStandings> }> = [];
    for (const phase of phases) {
      const rules = resolveRulesetConfig(phase.ruleset_id, rulesets, tournament.default_ruleset_id);
      if (phase.kind !== "groups") continue;
      for (const grp of groups.filter((g) => g.phase_id === phase.id)) {
        const members = groupTeams
          .filter((gt) => gt.group_id === grp.id)
          .map((gt) => ({ id: gt.registration_id, name: regToTeam.get(gt.registration_id)?.name ?? "Equipo" }));
        if (!members.length) continue;
        const grpMatches: StandingMatch[] = matches
          .filter((m) => m.group_id === grp.id && (m.status === "finished" || m.status === "walkover") && m.home_registration_id && m.away_registration_id)
          .map((m) => ({
            id: m.id,
            homeTeamId: m.home_registration_id!,
            awayTeamId: m.away_registration_id!,
            resultType: m.result_type === "normal" ? "played" : m.result_type,
            winnerTeamId: m.winner_registration_id ?? undefined,
            sets: sets.filter((s) => s.match_id === m.id).sort((a, b) => a.set_number - b.set_number).map((s) => ({ home: s.home_points, away: s.away_points })),
          }));
        try {
          out.push({ groupName: `${phase.name} - Grupo ${grp.name}`, rows: calculateStandings(members, grpMatches, rules) });
        } catch {
          // skip
        }
      }
    }
    return out;
  }

  function handleExportExcel() {
    const standingsByGroup = buildStandingsExport();
    exportTournamentExcel({
      tournamentName: tournament.name,
      teams: [...regToTeam.values()].map((tm) => ({
        ...tm,
        playersCount: players.filter((p) => p.registration_id === tm.id).length,
      })),
      matches: matches.map((m) => {
        const mSets = sets.filter((s) => s.match_id === m.id).sort((a, b) => a.set_number - b.set_number);
        return {
          matchNumber: m.match_number,
          phaseName: phases.find((p) => p.id === m.phase_id)?.name ?? "-",
          roundLabel: m.round_label ?? "-",
          courtName: courts.find((c) => c.id === m.court_id)?.name ?? "-",
          scheduledAt: m.scheduled_at,
          homeName: m.home_registration_id ? regToTeam.get(m.home_registration_id)?.name ?? "Por definir" : "Por definir",
          awayName: m.away_registration_id ? regToTeam.get(m.away_registration_id)?.name ?? "Por definir" : "Por definir",
          status: m.status,
          setsText: mSets.map((s) => `${s.home_points}-${s.away_points}`).join(" / "),
          winnerName: m.winner_registration_id ? regToTeam.get(m.winner_registration_id)?.name ?? "-" : "-",
        };
      }),
      standingsByGroup,
      awards: savedAwards.map((a) => {
        const pl = players.find((p) => p.id === a.player_id);
        return {
          award: a.award,
          playerName: pl?.full_name ?? "-",
          teamName: pl ? regToTeam.get(pl.registration_id)?.name ?? "-" : "-",
          note: a.note ?? "",
        };
      }),
    });
  }

  async function handleExportPrefilledSheets() {
    const payload: ScoresheetMatchData[] = matches.map((m) => {
      const homeRoster = players
        .filter((p) => p.registration_id === m.home_registration_id)
        .map((p) => ({ jerseyNumber: p.jersey_number, fullName: p.full_name, isCaptain: p.is_captain, isLibero: p.is_libero }));
      const awayRoster = players
        .filter((p) => p.registration_id === m.away_registration_id)
        .map((p) => ({ jerseyNumber: p.jersey_number, fullName: p.full_name, isCaptain: p.is_captain, isLibero: p.is_libero }));
      return {
        tournamentName: tournament.name,
        category: tournament.category,
        gender: tournament.gender,
        city: tournament.city ?? "",
        venue: tournament.venue ?? "",
        matchNumber: m.match_number,
        phaseName: phases.find((p) => p.id === m.phase_id)?.name ?? "Fase",
        roundLabel: m.round_label ?? "",
        courtName: courts.find((c) => c.id === m.court_id)?.name ?? "Por definir",
        scheduledAt: m.scheduled_at,
        homeTeamName: m.home_registration_id ? regToTeam.get(m.home_registration_id)?.name ?? "Equipo A" : "Por definir",
        awayTeamName: m.away_registration_id ? regToTeam.get(m.away_registration_id)?.name ?? "Equipo B" : "Por definir",
        homeRoster,
        awayRoster,
      };
    });
    if (payload.length === 0) { setError("No hay partidos generados para imprimir planillas."); return; }
    await downloadPrefilledScoresheetsPdf(payload, `${tournament.slug || "torneo"}-planillas.pdf`);
  }

  async function handleExportSchedulePdf() {
    const lines = matches.map((m) => {
      const time = m.scheduled_at ? new Date(m.scheduled_at).toLocaleString("es") : "Sin horario";
      const court = courts.find((c) => c.id === m.court_id)?.name ?? "Sin cancha";
      const h = m.home_registration_id ? regToTeam.get(m.home_registration_id)?.name ?? "?" : "Por definir";
      const a = m.away_registration_id ? regToTeam.get(m.away_registration_id)?.name ?? "?" : "Por definir";
      return `#${m.match_number} · ${time} · ${court} · ${h} vs ${a}`;
    });
    await downloadReportPdf({
      title: `${tournament.name} — Calendario`,
      subtitle: `${tournament.category} · ${tournament.city ?? ""}`,
      sections: [{ heading: "Programación general", lines: lines.length ? lines : ["Sin partidos."] }],
      filename: `${tournament.slug || "torneo"}-calendario.pdf`,
    });
  }

  async function handleExportStandingsAndDiplomaPdf() {
    const groupsData = buildStandingsExport();
    const sections = groupsData.map((g) => ({
      heading: g.groupName,
      lines: g.rows.map((r) => `${r.position}. ${r.teamName} — ${r.matchPoints} pts (PJ ${r.matchesPlayed}, PG ${r.matchesWon}, Sets ${r.setsWon}-${r.setsLost})`),
    }));
    if (savedAwards.length > 0) {
      sections.push({
        heading: "Acta de Premios y Equipo Ideal",
        lines: savedAwards.map((a) => {
          const pl = players.find((p) => p.id === a.player_id);
          const tm = pl ? regToTeam.get(pl.registration_id)?.name : "";
          return `${a.award}: ${pl?.full_name ?? "-"} (${tm ?? "-"})`;
        }),
      });
    }
    await downloadReportPdf({
      title: `${tournament.name} — Acta y Tablas Oficiales`,
      subtitle: `${tournament.category} · ${tournament.start_date ?? ""}`,
      sections: sections.length ? sections : [{ heading: "Sin datos", lines: ["Aún no hay tablas calculadas."] }],
      filename: `${tournament.slug || "torneo"}-acta-tablas.pdf`,
    });
  }

  function handleShareWhatsAppCard() {
    const theme = tournament.theme as { primaryColor?: string; accentColor?: string } | undefined;
    const recent = matches
      .filter((m) => m.status === "finished" || m.status === "walkover")
      .slice(-12)
      .map((m) => {
        const h = m.home_registration_id ? regToTeam.get(m.home_registration_id)?.name ?? "A" : "A";
        const a = m.away_registration_id ? regToTeam.get(m.away_registration_id)?.name ?? "B" : "B";
        const mSets = sets.filter((s) => s.match_id === m.id).sort((x, y) => x.set_number - y.set_number);
        const score = mSets.length ? mSets.map((s) => `${s.home_points}-${s.away_points}`).join(" / ") : "W.O.";
        return `#${m.match_number} ${h} vs ${a}: ${score}`;
      });
    downloadShareImagePng({
      tournamentName: tournament.name,
      heading: "Resultados del torneo",
      lines: recent.length ? recent : ["Torneo listo para comenzar"],
      primaryColor: theme?.primaryColor,
      accentColor: theme?.accentColor,
      filename: `${tournament.slug || "torneo"}-resultados.png`,
    });
  }

  if (loading) return <div className="loading-card">Cargando premios y exportaciones…</div>;

  return (
    <div className="standings-stack">
      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">RANKING Y EQUIPO IDEAL FIVB</p><h2>Premios y mejores jugadoras</h2></div>
          {canManage && (
            <div className="inline-actions">
              <button className="secondary-button" type="button" onClick={applyIdealProposal}>Sugerir desde ranking</button>
              <button className="primary-button compact-btn" type="button" disabled={saving} onClick={() => void saveTournamentAwards()}>Guardar premios</button>
            </div>
          )}
        </div>

        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}

        <div className="subpanel-grid">
          <div className="player-form">
            <h3>Ranking acumulado por puesto</h3>
            {(["mvp", "setter", "outside", "opposite", "middle", "libero"] as AwardPosition[]).map((pos) => {
              const rows = rankedByPos.get(pos) ?? [];
              return (
                <div key={pos} className="award-rank-block">
                  <strong>{t(`positions.${pos}`, pos)}</strong>
                  {rows.length === 0 ? <small>Sin votos en partidos</small> : rows.slice(0, 3).map((r) => (
                    <span key={r.playerId}>{r.playerName} ({r.teamName}) — <b>{r.awardsCount}</b></span>
                  ))}
                </div>
              );
            })}
          </div>

          <div className="player-form">
            <h3>Selección final (Equipo Ideal)</h3>
            <div className="awards-pick-grid">
              {finalAwardSlots.map((slot) => (
                <label key={slot.key}>{slot.label}
                  <select
                    value={selectedAwards[slot.key] ?? ""}
                    disabled={!canManage}
                    onChange={(e) => setSelectedAwards((prev) => ({ ...prev, [slot.key]: e.target.value }))}
                  >
                    <option value="">Seleccionar jugadora</option>
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({regToTeam.get(p.registration_id)?.name ?? ""})
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">PDF, EXCEL, PLANILLAS E IMÁGENES</p><h2>Centro de exportación y QR público</h2></div>
        </div>
        <div className="export-actions-grid">
          <button className="secondary-button" type="button" onClick={() => void handleExportPrefilledSheets()}>📄 Planillas pre-llenadas (PDF)</button>
          <button className="secondary-button" type="button" onClick={() => void handleExportSchedulePdf()}>🗓️ Calendario general (PDF)</button>
          <button className="secondary-button" type="button" onClick={() => void handleExportStandingsAndDiplomaPdf()}>🏆 Tablas y Acta Final (PDF)</button>
          <button className="secondary-button" type="button" onClick={handleExportExcel}>📊 Respaldo completo (Excel)</button>
          <button className="secondary-button" type="button" onClick={handleShareWhatsAppCard}>📱 Tarjeta WhatsApp (PNG)</button>
        </div>

        <div className="coach-link-banner" style={{ marginTop: 18 }}>
          {publicQr && <img src={publicQr} alt="QR vista pública" width={96} height={96} />}
          <div>
            <small>VISTA PÚBLICA Y MODO TV DEL TORNEO</small>
            <strong>{tournament.status === "draft" ? "Publica el torneo en Ajustes para habilitar la vista pública" : "Enlace público activo"}</strong>
            <code>{publicUrl}</code>
            <div className="inline-actions">
              <button className="secondary-button" type="button" onClick={() => void navigator.clipboard.writeText(publicUrl)}>Copiar enlace público</button>
              <a className="secondary-button" href={publicUrl} target="_blank" rel="noreferrer">Abrir vista pública ↗</a>
              <a className="secondary-button" href={`${publicUrl}&tv=1`} target="_blank" rel="noreferrer">Abrir modo TV 📺</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
