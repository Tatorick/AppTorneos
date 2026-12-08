import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { validateMatch, type SetScore } from "@torneos/engine";
import { enqueueOfflineScore, listOfflineScores, removeOfflineScore, type OfflineScorePayload } from "../../lib/offlineQueue";
import { supabase } from "../../lib/supabase";
import {
  resolveRulesetConfig,
  type CourtRecord,
  type MatchRecord,
  type MatchSetRecord,
  type PhaseRecord,
  type RulesetRecord,
  type TournamentRecord,
} from "./types";

type RosterOption = { id: string; registration_id: string; full_name: string; jersey_number: number | null; position: string | null };
type ScoresheetFile = { id: string; match_id: string; storage_path: string; uploaded_at: string };

type Props = {
  tournament: TournamentRecord;
  canScore: boolean;
  canManage: boolean;
};

export default function ScoringDesk({ tournament, canScore, canManage }: Props) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [sets, setSets] = useState<MatchSetRecord[]>([]);
  const [courts, setCourts] = useState<CourtRecord[]>([]);
  const [phases, setPhases] = useState<PhaseRecord[]>([]);
  const [rulesets, setRulesets] = useState<RulesetRecord[]>([]);
  const [teamNames, setTeamNames] = useState<Map<string, string>>(new Map());
  const [files, setFiles] = useState<ScoresheetFile[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [roster, setRoster] = useState<RosterOption[]>([]);
  const [draftSets, setDraftSets] = useState<SetScore[]>([{ home: 25, away: 20 }, { home: 25, away: 20 }]);
  const [resultType, setResultType] = useState<"normal" | "walkover" | "retired" | "disqualified">("normal");
  const [manualWinner, setManualWinner] = useState<string>("");
  const [matchAwards, setMatchAwards] = useState<Record<string, string>>({});
  const [offlineQueue, setOfflineQueue] = useState<OfflineScorePayload[]>([]);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [darkDesk, setDarkDesk] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      setOfflineQueue(await listOfflineScores(tournament.id));
    } catch {
      // IndexedDB unavailable in non-standard environment
    }
  }, [tournament.id]);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [matchRes, setRes, courtRes, phaseRes, ruleRes, regRes, teamRes, fileRes] = await Promise.all([
      supabase.from("matches").select("*").eq("tournament_id", tournament.id).order("match_number"),
      supabase.from("match_sets").select("*").eq("tournament_id", tournament.id).order("set_number"),
      supabase.from("courts").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("phases").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("rulesets").select("*").order("name"),
      supabase.from("registrations").select("id, team_id").eq("tournament_id", tournament.id),
      supabase.from("teams").select("id, name"),
      supabase.from("scoresheet_files").select("id, match_id, storage_path, uploaded_at").eq("tournament_id", tournament.id),
    ]);

    setMatches((matchRes.data ?? []) as MatchRecord[]);
    setSets((setRes.data ?? []) as MatchSetRecord[]);
    setCourts((courtRes.data ?? []) as CourtRecord[]);
    setPhases((phaseRes.data ?? []) as PhaseRecord[]);
    setRulesets((ruleRes.data ?? []) as RulesetRecord[]);
    setFiles((fileRes.data ?? []) as ScoresheetFile[]);

    const tMap = new Map(((teamRes.data ?? []) as Array<{ id: string; name: string }>).map((t) => [t.id, t.name]));
    const regMap = new Map<string, string>();
    for (const r of (regRes.data ?? []) as Array<{ id: string; team_id: string }>) {
      regMap.set(r.id, tMap.get(r.team_id) ?? "Equipo");
    }
    setTeamNames(regMap);
    await refreshQueue();
    setLoading(false);
  }, [refreshQueue, tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectedMatch = useMemo(() => matches.find((m) => m.id === selectedMatchId) ?? null, [matches, selectedMatchId]);

  const selectedRuleset = useMemo(() => {
    if (!selectedMatch) return resolveRulesetConfig(null, rulesets, tournament.default_ruleset_id);
    const phase = phases.find((p) => p.id === selectedMatch.phase_id);
    return resolveRulesetConfig(selectedMatch.ruleset_id ?? phase?.ruleset_id, rulesets, tournament.default_ruleset_id);
  }, [phases, rulesets, selectedMatch, tournament.default_ruleset_id]);

  useEffect(() => {
    async function loadMatchDetails() {
      if (!selectedMatch || !supabase) return;
      const existingSets = sets
        .filter((s) => s.match_id === selectedMatch.id)
        .sort((a, b) => a.set_number - b.set_number)
        .map((s) => ({ home: s.home_points, away: s.away_points }));
      setDraftSets(
        existingSets.length
          ? existingSets
          : Array.from({ length: Math.ceil(selectedRuleset.bestOf / 2) }, () => ({ home: 25, away: 20 })),
      );
      setResultType(selectedMatch.result_type || "normal");
      setManualWinner(selectedMatch.winner_registration_id || selectedMatch.home_registration_id || "");

      const [rosterRes, awardsRes] = await Promise.all([
        supabase.rpc("list_match_roster", { p_match_id: selectedMatch.id }),
        supabase.from("match_awards").select("position, player_id").eq("match_id", selectedMatch.id),
      ]);
      setRoster((rosterRes.data ?? []) as RosterOption[]);
      const awardMap: Record<string, string> = {};
      for (const row of (awardsRes.data ?? []) as Array<{ position: string; player_id: string }>) {
        awardMap[row.position] = row.player_id;
      }
      setMatchAwards(awardMap);
    }
    void loadMatchDetails();
  }, [selectedMatch, selectedRuleset.bestOf, sets]);

  const validation = useMemo(() => {
    if (resultType !== "normal") return { valid: true as const, winner: "home" as const };
    return validateMatch(draftSets, selectedRuleset);
  }, [draftSets, resultType, selectedRuleset]);

  async function saveScore(status: "live" | "finished" | "walkover") {
    if (!selectedMatch || !supabase || !canScore) return;
    if (!selectedMatch.home_registration_id || !selectedMatch.away_registration_id) {
      setError("Este partido aún tiene participantes por definir.");
      return;
    }

    let winnerRegId: string | null = null;
    if (status === "walkover" || resultType !== "normal") {
      winnerRegId = manualWinner || selectedMatch.home_registration_id;
    } else if (status === "finished") {
      if (!validation.valid) {
        setError(validation.reason);
        return;
      }
      winnerRegId = validation.winner === "home" ? selectedMatch.home_registration_id : selectedMatch.away_registration_id;
    }

    const wasAlreadyFinished = selectedMatch.status === "finished" || selectedMatch.status === "walkover";
    let reason: string | null = null;
    if (wasAlreadyFinished) {
      reason = window.prompt("Este partido ya tenía resultado. Indica el motivo de la corrección:");
      if (!reason || reason.trim().length < 3) return;
    }

    const setsPayload =
      resultType === "walkover"
        ? []
        : draftSets.map((s, idx) => ({ set_number: idx + 1, home_points: Number(s.home), away_points: Number(s.away) }));

    setSaving(true);
    setError("");
    setNotice("");

    if (!navigator.onLine) {
      await enqueueOfflineScore({
        matchId: selectedMatch.id,
        tournamentId: tournament.id,
        status,
        resultType,
        winnerRegistrationId: winnerRegId,
        sets: setsPayload,
        reason,
      });
      await refreshQueue();
      setNotice("Sin conexión: resultado guardado en cola offline local. Se sincronizará al recuperar red.");
      setSaving(false);
      return;
    }

    const { error: rpcErr } = await supabase.rpc("record_match_result", {
      p_match_id: selectedMatch.id,
      p_status: status,
      p_result_type: resultType,
      p_winner_registration_id: winnerRegId,
      p_sets: setsPayload,
      p_reason: reason,
    });

    if (rpcErr) {
      setError(rpcErr.message);
      setSaving(false);
      return;
    }

    // Save match awards if chosen
    for (const [position, playerId] of Object.entries(matchAwards)) {
      if (!playerId) continue;
      await supabase.from("match_awards").upsert({
        match_id: selectedMatch.id,
        tournament_id: tournament.id,
        position,
        player_id: playerId,
      });
    }

    setNotice("Resultado guardado y tablas actualizadas.");
    await refresh();
    setSaving(false);
  }

  async function syncOfflineQueue() {
    if (!supabase || offlineQueue.length === 0) return;
    setSaving(true);
    setError("");
    let synced = 0;
    for (const item of offlineQueue) {
      const remoteMatch = matches.find((m) => m.id === item.matchId);
      if (remoteMatch?.locked) {
        setError(`Conflicto: el partido #${remoteMatch.match_number} fue bloqueado en el servidor. Revísalo manualmente.`);
        continue;
      }
      const { error: rpcErr } = await supabase.rpc("record_match_result", {
        p_match_id: item.matchId,
        p_status: item.status,
        p_result_type: item.resultType,
        p_winner_registration_id: item.winnerRegistrationId,
        p_sets: item.sets,
        p_reason: item.reason ?? "Sincronizado desde cola offline",
      });
      if (!rpcErr) {
        await removeOfflineScore(item.id);
        synced += 1;
      }
    }
    setNotice(`${synced} resultado(s) offline sincronizado(s).`);
    await refresh();
    setSaving(false);
  }

  async function confirmAndLock() {
    if (!selectedMatch || !supabase) return;
    setSaving(true);
    const { error: rpcErr } = await supabase.rpc("confirm_and_lock_match", { p_match_id: selectedMatch.id });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice("Resultado confirmado y partido bloqueado.");
      await refresh();
    }
    setSaving(false);
  }

  async function reopenMatch() {
    if (!selectedMatch || !supabase || !canManage) return;
    const reason = window.prompt("Motivo obligatorio para reabrir el partido bloqueado:");
    if (!reason || reason.trim().length < 3) return;
    setSaving(true);
    const { error: rpcErr } = await supabase.rpc("reopen_match", { p_match_id: selectedMatch.id, p_reason: reason.trim() });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice("Partido reabierto y registrado en auditoría.");
      await refresh();
    }
    setSaving(false);
  }

  async function uploadScoresheetPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selectedMatch || !supabase) return;
    setSaving(true);
    setError("");
    const ext = file.name.split(".").pop() || "jpg";
    const path = `${tournament.id}/${selectedMatch.id}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("scoresheets").upload(path, file, { upsert: false });
    if (upErr) {
      setError(upErr.message);
      setSaving(false);
      return;
    }
    const { error: dbErr } = await supabase.from("scoresheet_files").insert({
      match_id: selectedMatch.id,
      tournament_id: tournament.id,
      storage_path: path,
    });
    if (dbErr) setError(dbErr.message);
    else {
      setNotice("Foto de planilla adjuntada.");
      await refresh();
    }
    setSaving(false);
  }

  async function viewScoresheet(storagePath: string) {
    if (!supabase) return;
    const { data, error: signErr } = await supabase.storage.from("scoresheets").createSignedUrl(storagePath, 120);
    if (signErr || !data?.signedUrl) setError(signErr?.message ?? "No se pudo abrir la planilla.");
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  if (loading) return <div className="loading-card">Cargando mesa de control…</div>;

  const homeName = selectedMatch?.home_registration_id ? teamNames.get(selectedMatch.home_registration_id) ?? "Local" : "Por definir";
  const awayName = selectedMatch?.away_registration_id ? teamNames.get(selectedMatch.away_registration_id) ?? "Visitante" : "Por definir";
  const matchFiles = selectedMatch ? files.filter((f) => f.match_id === selectedMatch.id) : [];

  return (
    <section className={`panel team-management${darkDesk ? " desk-dark" : ""}`}>
      <div className="panel-heading">
        <div>
          <p className="eyebrow">OPERACIÓN EN CANCHA · {isOnline ? "EN LÍNEA" : "MODO OFFLINE"}</p>
          <h2>Mesa de control y resultados</h2>
        </div>
        <div className="inline-actions">
          <button className="secondary-button" type="button" onClick={() => setDarkDesk((v) => !v)}>
            {darkDesk ? "Modo claro" : "Modo oscuro pabellón"}
          </button>
          {offlineQueue.length > 0 && (
            <button className="primary-button compact-btn" type="button" disabled={!isOnline || saving} onClick={() => void syncOfflineQueue()}>
              Sincronizar ({offlineQueue.length})
            </button>
          )}
        </div>
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}

      <div className="scoring-layout">
        <div className="scoring-match-list">
          {matches.length === 0 ? <p className="empty-copy">Genera partidos primero en "Fases y sorteo".</p> : matches.map((m) => {
            const h = m.home_registration_id ? teamNames.get(m.home_registration_id) ?? "Por definir" : "Por definir";
            const a = m.away_registration_id ? teamNames.get(m.away_registration_id) ?? "Por definir" : "Por definir";
            const court = courts.find((c) => c.id === m.court_id)?.name ?? "Sin cancha";
            const mSets = sets.filter((s) => s.match_id === m.id).sort((x, y) => x.set_number - y.set_number);
            return (
              <button
                key={m.id}
                type="button"
                className={`scoring-match-item${m.id === selectedMatchId ? " is-active" : ""}`}
                onClick={() => setSelectedMatchId(m.id)}
              >
                <div className="scoring-item-top">
                  <span>#{m.match_number} · {court}</span>
                  <span className="status-pill">{m.locked ? "🔒 Cerrado" : m.status}</span>
                </div>
                <strong>{h} vs {a}</strong>
                <small>{mSets.length ? mSets.map((s) => `${s.home_points}-${s.away_points}`).join(" / ") : m.round_label || "Programado"}</small>
              </button>
            );
          })}
        </div>

        {selectedMatch ? (
          <div className="scoring-editor">
            <div className="scoring-scoreboard-head">
              <div>
                <small>PARTIDO #{selectedMatch.match_number} · {selectedRuleset.name}</small>
                <h3>{homeName} <span>vs</span> {awayName}</h3>
              </div>
              {selectedMatch.locked && canManage && (
                <button className="secondary-button" type="button" disabled={saving} onClick={() => void reopenMatch()}>
                  Reabrir partido
                </button>
              )}
            </div>

            <div className="form-row">
              <label>Tipo de resultado
                <select value={resultType} disabled={!canScore || selectedMatch.locked} onChange={(e) => setResultType(e.target.value as typeof resultType)}>
                  <option value="normal">Partido jugado (FIVB)</option>
                  <option value="walkover">W.O. (incomparecencia)</option>
                  <option value="retired">Retiro</option>
                  <option value="disqualified">Descalificación</option>
                </select>
              </label>
              {resultType !== "normal" && (
                <label>Equipo ganador
                  <select value={manualWinner} disabled={!canScore || selectedMatch.locked} onChange={(e) => setManualWinner(e.target.value)}>
                    {selectedMatch.home_registration_id && <option value={selectedMatch.home_registration_id}>{homeName}</option>}
                    {selectedMatch.away_registration_id && <option value={selectedMatch.away_registration_id}>{awayName}</option>}
                  </select>
                </label>
              )}
            </div>

            {resultType !== "walkover" && (
              <div className="sets-grid">
                {draftSets.map((set, idx) => (
                  <div key={idx} className="set-score-row">
                    <span>Set {idx + 1}</span>
                    <input
                      type="number"
                      min="0"
                      max="99"
                      aria-label={`Set ${idx + 1} ${homeName}`}
                      value={set.home}
                      disabled={!canScore || selectedMatch.locked}
                      onChange={(e) => setDraftSets((prev) => prev.map((s, i) => (i === idx ? { ...s, home: Number(e.target.value) } : s)))}
                    />
                    <b>—</b>
                    <input
                      type="number"
                      min="0"
                      max="99"
                      aria-label={`Set ${idx + 1} ${awayName}`}
                      value={set.away}
                      disabled={!canScore || selectedMatch.locked}
                      onChange={(e) => setDraftSets((prev) => prev.map((s, i) => (i === idx ? { ...s, away: Number(e.target.value) } : s)))}
                    />
                    {draftSets.length > 1 && canScore && !selectedMatch.locked && (
                      <button className="remove-player" type="button" onClick={() => setDraftSets((prev) => prev.filter((_, i) => i !== idx))}>×</button>
                    )}
                  </div>
                ))}
                {draftSets.length < selectedRuleset.bestOf && canScore && !selectedMatch.locked && (
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => setDraftSets((prev) => [...prev, { home: 15, away: 10 }])}
                  >
                    ＋ Agregar set
                  </button>
                )}
              </div>
            )}

            {!validation.valid && resultType === "normal" && <p className="inline-note">{validation.reason}</p>}

            {/* Best players by position */}
            <div className="player-form">
              <h3>Mejores jugadoras del partido (opcional)</h3>
              <div className="awards-pick-grid">
                {[
                  ["setter", "Armadora"],
                  ["outside", "Punta"],
                  ["opposite", "Opuesta"],
                  ["middle", "Central"],
                  ["libero", "Líbero"],
                  ["mvp", "MVP"],
                ].map(([pos, label]) => (
                  <label key={pos}>{label}
                    <select
                      value={matchAwards[pos] ?? ""}
                      disabled={!canScore || selectedMatch.locked}
                      onChange={(e) => setMatchAwards((prev) => ({ ...prev, [pos]: e.target.value }))}
                    >
                      <option value="">Sin asignar</option>
                      {roster.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.jersey_number ?? "-"} {p.full_name} ({teamNames.get(p.registration_id) ?? ""})
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            {/* Scoresheet photo upload */}
            <div className="player-form">
              <h3>Foto de la planilla física</h3>
              <div className="inline-actions">
                {canScore && (
                  <label className="secondary-button file-button">
                    Subir foto / PDF de planilla
                    <input type="file" accept="image/*,.pdf" capture="environment" hidden onChange={(e) => void uploadScoresheetPhoto(e)} />
                  </label>
                )}
                {matchFiles.map((file, idx) => (
                  <button key={file.id} className="text-button" type="button" onClick={() => void viewScoresheet(file.storage_path)}>
                    Ver planilla #{idx + 1}
                  </button>
                ))}
              </div>
            </div>

            {canScore && !selectedMatch.locked && (
              <div className="inline-actions" style={{ marginTop: 14 }}>
                <button className="secondary-button" type="button" disabled={saving} onClick={() => void saveScore("live")}>
                  Guardar en juego
                </button>
                <button
                  className="primary-button compact-btn"
                  type="button"
                  disabled={saving}
                  onClick={() => void saveScore(resultType === "walkover" ? "walkover" : "finished")}
                >
                  Finalizar partido
                </button>
                {(selectedMatch.status === "finished" || selectedMatch.status === "walkover") && (
                  <button className="secondary-button" type="button" disabled={saving} onClick={() => void confirmAndLock()}>
                    Confirmar y bloquear 🔒
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="empty-dashboard compact-empty"><h3>Selecciona un partido</h3><p>Elige un partido de la lista para registrar sets, foto de planilla y premios.</p></div>
        )}
      </div>
    </section>
  );
}
