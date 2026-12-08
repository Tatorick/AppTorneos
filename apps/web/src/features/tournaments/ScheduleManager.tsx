import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  autoScheduleMatches,
  shiftSchedule,
  validateSchedule,
  type DailyPlayWindow,
  type SchedulableMatch,
} from "@torneos/engine";
import { supabase } from "../../lib/supabase";
import type { CourtRecord, MatchRecord, PhaseRecord, ScheduleBlockRecord, TournamentRecord } from "./types";

type Props = {
  tournament: TournamentRecord;
  canManage: boolean;
};

export default function ScheduleManager({ tournament, canManage }: Props) {
  const [courts, setCourts] = useState<CourtRecord[]>([]);
  const [phases, setPhases] = useState<PhaseRecord[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [blocks, setBlocks] = useState<ScheduleBlockRecord[]>([]);
  const [teamNames, setTeamNames] = useState<Map<string, string>>(new Map());
  const [playDay, setPlayDay] = useState(tournament.start_date || new Date().toISOString().slice(0, 10));
  const [startHour, setStartHour] = useState("08:30");
  const [endHour, setEndHour] = useState("19:00");
  const [minRestMin, setMinRestMin] = useState(30);
  const [changeOverMin, setChangeOverMin] = useState(5);
  const [draggedMatchId, setDraggedMatchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [courtRes, phaseRes, matchRes, blockRes, regRes, teamRes] = await Promise.all([
      supabase.from("courts").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("phases").select("*").eq("tournament_id", tournament.id).order("position"),
      supabase.from("matches").select("*").eq("tournament_id", tournament.id).order("match_number"),
      supabase.from("schedule_blocks").select("*").eq("tournament_id", tournament.id).order("starts_at"),
      supabase.from("registrations").select("id, team_id").eq("tournament_id", tournament.id),
      supabase.from("teams").select("id, name"),
    ]);

    setCourts((courtRes.data ?? []) as CourtRecord[]);
    setPhases((phaseRes.data ?? []) as PhaseRecord[]);
    setMatches((matchRes.data ?? []) as MatchRecord[]);
    setBlocks((blockRes.data ?? []) as ScheduleBlockRecord[]);

    const tMap = new Map(((teamRes.data ?? []) as Array<{ id: string; name: string }>).map((t) => [t.id, t.name]));
    const regMap = new Map<string, string>();
    for (const r of (regRes.data ?? []) as Array<{ id: string; team_id: string }>) {
      regMap.set(r.id, tMap.get(r.team_id) ?? "Equipo");
    }
    setTeamNames(regMap);
    setLoading(false);
  }, [tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const days: DailyPlayWindow[] = useMemo(() => [{ date: playDay, startHour, endHour }], [endHour, playDay, startHour]);

  const schedulableMatches: SchedulableMatch[] = useMemo(() => {
    const phasePosMap = new Map(phases.map((p) => [p.id, p.position]));
    return matches.map((m) => {
      const deps: string[] = [];
      const homeSrc = (m.home_slot as { source_match_id?: string })?.source_match_id;
      const awaySrc = (m.away_slot as { source_match_id?: string })?.source_match_id;
      if (homeSrc) deps.push(homeSrc);
      if (awaySrc) deps.push(awaySrc);
      return {
        id: m.id,
        phasePosition: phasePosMap.get(m.phase_id ?? "") ?? 1,
        roundNumber: 1,
        matchNumber: m.match_number,
        homeTeamId: m.home_registration_id,
        awayTeamId: m.away_registration_id,
        dependsOnMatchIds: deps,
        durationMin: m.duration_min ?? 40,
        courtId: m.court_id,
        scheduledAt: m.scheduled_at,
      };
    });
  }, [matches, phases]);

  const engineBlocks = useMemo(
    () => blocks.map((b) => ({ id: b.id, courtId: b.court_id, startsAt: b.starts_at, endsAt: b.ends_at, reason: b.reason })),
    [blocks],
  );

  const conflicts = useMemo(
    () =>
      validateSchedule(schedulableMatches, {
        days,
        blocks: engineBlocks,
        defaultDurationMin: 40,
        changeOverMin,
        minRestMin,
      }),
    [changeOverMin, days, engineBlocks, minRestMin, schedulableMatches],
  );

  const conflictsByMatch = useMemo(() => {
    const map = new Map<string, typeof conflicts>();
    for (const c of conflicts) {
      const list = map.get(c.matchId) ?? [];
      list.push(c);
      map.set(c.matchId, list);
      if (c.relatedMatchId) {
        const rel = map.get(c.relatedMatchId) ?? [];
        rel.push(c);
        map.set(c.relatedMatchId, rel);
      }
    }
    return map;
  }, [conflicts]);

  async function saveBulkSchedule(items: Array<{ match_id: string; court_id: string | null; scheduled_at: string | null }>) {
    if (!supabase || !canManage) return;
    setSaving(true);
    setError("");
    const { error: rpcErr } = await supabase.rpc("save_match_schedule", {
      p_tournament_id: tournament.id,
      p_schedule: items,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice("Horarios actualizados.");
      await refresh();
    }
    setSaving(false);
  }

  async function runAutoSchedule() {
    if (courts.filter((c) => c.active).length === 0) {
      setError("Activa al menos una cancha antes de programar.");
      return;
    }
    const { scheduled, unscheduledIds } = autoScheduleMatches(schedulableMatches, {
      courts: courts.map((c) => ({ id: c.id, name: c.name, active: c.active })),
      days,
      blocks: engineBlocks,
      defaultDurationMin: 40,
      changeOverMin,
      minRestMin,
    });
    await saveBulkSchedule(
      scheduled.map((s) => ({ match_id: s.id, court_id: s.courtId, scheduled_at: s.scheduledAt })),
    );
    if (unscheduledIds.length > 0) {
      setNotice(`Programados parcialmente. ${unscheduledIds.length} partido(s) requieren otro día o más horas.`);
    }
  }

  async function assignSlot(matchId: string, courtId: string, timeStr: string) {
    if (!canManage || !timeStr) return;
    const iso = new Date(`${playDay}T${timeStr}:00`).toISOString();
    await saveBulkSchedule([{ match_id: matchId, court_id: courtId, scheduled_at: iso }]);
  }

  async function handleShiftSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const courtId = String(values.get("court_id") ?? "") || null;
    const fromTime = String(values.get("from_time") ?? "08:00");
    const deltaMinutes = Number(values.get("delta_minutes") ?? 30);
    const shifted = shiftSchedule(
      matches.map((m) => ({ id: m.id, courtId: m.court_id, scheduledAt: m.scheduled_at })),
      { courtId, fromIso: new Date(`${playDay}T${fromTime}:00`).toISOString(), deltaMinutes },
    );
    await saveBulkSchedule(
      shifted.map((s) => ({ match_id: s.id, court_id: s.courtId ?? null, scheduled_at: s.scheduledAt ?? null })),
    );
  }

  async function addBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const startT = String(values.get("start_time") ?? "12:00");
    const endT = String(values.get("end_time") ?? "13:00");
    const reason = String(values.get("reason") ?? "Almuerzo").trim();
    const courtId = String(values.get("court_id") ?? "") || null;
    setSaving(true);
    const { error: blkErr } = await supabase.from("schedule_blocks").insert({
      tournament_id: tournament.id,
      court_id: courtId,
      starts_at: new Date(`${playDay}T${startT}:00`).toISOString(),
      ends_at: new Date(`${playDay}T${endT}:00`).toISOString(),
      reason,
    });
    if (blkErr) setError(blkErr.message);
    else {
      form.reset();
      await refresh();
    }
    setSaving(false);
  }

  async function addCourt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) return;
    setSaving(true);
    await supabase.rpc("sync_tournament_courts", {
      p_tournament_id: tournament.id,
      p_courts: [...courts, { name, position: courts.length + 1, active: true }],
    });
    form.reset();
    await refresh();
    setSaving(false);
  }

  const slotHours = useMemo(() => {
    const slots: string[] = [];
    const startParts = startHour.split(":").map(Number);
    const endParts = endHour.split(":").map(Number);
    let mins = startParts[0] * 60 + startParts[1];
    const endMins = endParts[0] * 60 + endParts[1];
    while (mins < endMins) {
      const h = String(Math.floor(mins / 60)).padStart(2, "0");
      const m = String(mins % 60).padStart(2, "0");
      slots.push(`${h}:${m}`);
      mins += 45;
    }
    return slots;
  }, [endHour, startHour]);

  function matchLabel(m: MatchRecord): string {
    const home = m.home_registration_id ? teamNames.get(m.home_registration_id) ?? "Equipo A" : "Por definir";
    const away = m.away_registration_id ? teamNames.get(m.away_registration_id) ?? "Equipo B" : "Por definir";
    return `#${m.match_number} ${home} vs ${away}`;
  }

  if (loading) return <div className="loading-card">Cargando calendario…</div>;

  return (
    <section className="panel team-management">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PROGRAMACIÓN POR CANCHA Y CONFLICTOS</p>
          <h2>Calendario de partidos</h2>
        </div>
        {canManage && (
          <button className="primary-button compact-btn" type="button" disabled={saving} onClick={() => void runAutoSchedule()}>
            ⚡ Programar automáticamente
          </button>
        )}
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {conflicts.length > 0 && (
        <div className="notice notice-error" role="alert">
          <strong>{conflicts.length} conflicto(s) detectado(s):</strong> {conflicts.slice(0, 3).map((c) => c.message).join(" · ")}
        </div>
      )}

      <div className="schedule-toolbar">
        <label>Fecha de jornada<input type="date" value={playDay} onChange={(e) => setPlayDay(e.target.value)} /></label>
        <label>Inicio<input type="time" value={startHour} onChange={(e) => setStartHour(e.target.value)} /></label>
        <label>Fin<input type="time" value={endHour} onChange={(e) => setEndHour(e.target.value)} /></label>
        <label>Descanso mín. (min)<input type="number" min="0" max="180" value={minRestMin} onChange={(e) => setMinRestMin(Number(e.target.value))} /></label>
        <label>Cambio cancha (min)<input type="number" min="0" max="30" value={changeOverMin} onChange={(e) => setChangeOverMin(Number(e.target.value))} /></label>
      </div>

      <div className="schedule-grid-wrap">
        <table className="schedule-table">
          <thead>
            <tr>
              <th>Hora</th>
              {courts.map((court) => <th key={court.id}>{court.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {slotHours.map((slot) => (
              <tr key={slot}>
                <td className="slot-hour">{slot}</td>
                {courts.map((court) => {
                  const slotStart = new Date(`${playDay}T${slot}:00`).getTime();
                  const cellMatches = matches.filter((m) => {
                    if (m.court_id !== court.id || !m.scheduled_at) return false;
                    const diff = Math.abs(new Date(m.scheduled_at).getTime() - slotStart);
                    return diff < 25 * 60_000;
                  });
                  const cellBlock = blocks.find((b) => {
                    if (b.court_id && b.court_id !== court.id) return false;
                    return slotStart >= new Date(b.starts_at).getTime() && slotStart < new Date(b.ends_at).getTime();
                  });

                  return (
                    <td
                      key={court.id}
                      className={`schedule-cell${cellBlock ? " is-blocked" : ""}`}
                      onDragOver={(e) => canManage && e.preventDefault()}
                      onDrop={() => {
                        if (canManage && draggedMatchId) {
                          void assignSlot(draggedMatchId, court.id, slot);
                          setDraggedMatchId(null);
                        }
                      }}
                    >
                      {cellBlock && <span className="block-tag">{cellBlock.reason}</span>}
                      {cellMatches.map((m) => {
                        const mConflicts = conflictsByMatch.get(m.id) ?? [];
                        const hasHard = mConflicts.some((c) => c.severity === "hard");
                        const hasSoft = mConflicts.some((c) => c.severity === "soft");
                        return (
                          <div
                            key={m.id}
                            draggable={canManage && !m.locked}
                            onDragStart={() => setDraggedMatchId(m.id)}
                            className={`match-chip${hasHard ? " conflict-hard" : hasSoft ? " conflict-soft" : ""}`}
                            title={mConflicts.map((c) => c.message).join("\n")}
                          >
                            <strong>{matchLabel(m)}</strong>
                            <small>{m.round_label || "Partido"} {m.locked ? "🔒" : ""}</small>
                          </div>
                        );
                      })}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Unscheduled matches or manual editor */}
      <div className="unscheduled-box">
        <h3>Partidos ({matches.filter((m) => !m.scheduled_at).length} sin horario)</h3>
        <div className="unscheduled-list">
          {matches.filter((m) => !m.scheduled_at).map((m) => (
            <div
              key={m.id}
              draggable={canManage}
              onDragStart={() => setDraggedMatchId(m.id)}
              className="match-chip"
            >
              <strong>{matchLabel(m)}</strong>
              <small>{m.round_label || "Arrastra a una celda"}</small>
            </div>
          ))}
        </div>
      </div>

      {canManage && (
        <div className="subpanel-grid">
          <form className="player-form" onSubmit={(e) => void handleShiftSchedule(e)}>
            <h3>Reprogramación masiva (desplazar horarios)</h3>
            <div className="form-row">
              <label>Cancha
                <select name="court_id" defaultValue="">
                  <option value="">Todas las canchas</option>
                  {courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label>Desde hora<input name="from_time" type="time" defaultValue="14:00" required /></label>
            </div>
            <div className="form-row">
              <label>Desplazar minutos (+/-)<input name="delta_minutes" type="number" defaultValue="30" required /></label>
              <button className="secondary-button" type="submit" disabled={saving}>Desplazar horarios</button>
            </div>
          </form>

          <form className="player-form" onSubmit={(e) => void addBlock(e)}>
            <h3>Bloque de descanso o cierre de cancha</h3>
            <div className="form-row">
              <label>Cancha<select name="court_id" defaultValue=""><option value="">Todas</option>{courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Motivo<input name="reason" defaultValue="Almuerzo" required /></label>
            </div>
            <div className="form-row">
              <label>Desde<input name="start_time" type="time" defaultValue="12:30" required /></label>
              <label>Hasta<input name="end_time" type="time" defaultValue="13:30" required /></label>
            </div>
            <button className="secondary-button" type="submit" disabled={saving} style={{ marginTop: 10 }}>＋ Agregar bloqueo</button>
          </form>

          <form className="player-form" onSubmit={(e) => void addCourt(e)}>
            <h3>Agregar cancha</h3>
            <div className="form-row">
              <label>Nombre<input name="name" placeholder="Cancha auxiliar" required /></label>
              <button className="secondary-button" type="submit" disabled={saving}>＋ Añadir</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
