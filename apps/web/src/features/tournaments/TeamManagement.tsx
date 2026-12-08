import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { t } from "../../i18n";
import { makeQrDataUrl, parseTeamsSpreadsheet } from "../../lib/exporters";
import { supabase } from "../../lib/supabase";
import { generateCoachToken } from "../../lib/tokens";
import type { TournamentRecord } from "./types";

type Team = { id: string; name: string; club: string | null; city: string | null; country: string | null; coach_name: string | null };
type Registration = {
  id: string;
  team_id: string;
  status: string;
  source: string;
  strength: number | null;
  payment_status: string;
  review_note: string | null;
  coach_email: string | null;
};
type Player = {
  id: string;
  registration_id: string;
  full_name: string;
  jersey_number: number | null;
  position: string | null;
  is_captain: boolean;
  is_libero: boolean;
  birth_date: string | null;
  document_id: string | null;
};
type Payment = {
  id: string;
  registration_id: string;
  amount: number;
  method: string;
  reference: string | null;
  receipt_path: string | null;
  status: string;
  note: string | null;
  created_at: string;
};
type DocItem = {
  id: string;
  registration_id: string;
  player_id: string | null;
  kind: string;
  storage_path: string;
  file_name: string | null;
  verified: boolean;
};
type AgeException = { registration_id: string; player_id: string; reason: string };
type CoachLink = { id: string; registration_id: string | null; label: string | null; expires_at: string | null; revoked_at: string | null; created_at: string };

type Props = {
  tournament: TournamentRecord;
  organizationId: string;
  canManage: boolean;
  maxPlayers: number;
};

const positions = [
  ["setter", "Armadora"],
  ["outside", "Punta"],
  ["opposite", "Opuesta"],
  ["middle", "Central"],
  ["libero", "Líbero"],
] as const;

export default function TeamManagement({ tournament, organizationId, canManage, maxPlayers }: Props) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [exceptions, setExceptions] = useState<AgeException[]>([]);
  const [coachLinks, setCoachLinks] = useState<CoachLink[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [openRoster, setOpenRoster] = useState("");
  const [generatedLink, setGeneratedLink] = useState<{ url: string; qr: string; label: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [teamRes, regRes] = await Promise.all([
      supabase.from("teams").select("id, name, club, city, country, coach_name").eq("org_id", organizationId).order("name"),
      supabase
        .from("registrations")
        .select("id, team_id, status, source, strength, payment_status, review_note, coach_email")
        .eq("tournament_id", tournament.id)
        .order("created_at"),
    ]);

    if (teamRes.error) setError(teamRes.error.message);
    else setTeams((teamRes.data ?? []) as Team[]);
    if (regRes.error) setError(regRes.error.message);
    else setRegistrations((regRes.data ?? []) as Registration[]);

    if (canManage && !regRes.error) {
      const regIds = (regRes.data ?? []).map((item) => item.id);
      const [playerRes, payRes, docRes, excRes, linkRes] = await Promise.all([
        regIds.length
          ? supabase
              .from("registration_players")
              .select("id, registration_id, full_name, jersey_number, position, is_captain, is_libero, birth_date, document_id")
              .eq("tournament_id", tournament.id)
              .in("registration_id", regIds)
              .order("jersey_number")
          : Promise.resolve({ data: [], error: null }),
        supabase.from("registration_payments").select("*").eq("tournament_id", tournament.id).order("created_at", { ascending: false }),
        supabase.from("registration_documents").select("id, registration_id, player_id, kind, storage_path, file_name, verified").eq("tournament_id", tournament.id),
        supabase.from("age_exceptions").select("registration_id, player_id, reason").eq("tournament_id", tournament.id),
        supabase.from("coach_access_links").select("id, registration_id, label, expires_at, revoked_at, created_at").eq("tournament_id", tournament.id).order("created_at", { ascending: false }),
      ]);
      setPlayers((playerRes.data ?? []) as Player[]);
      setPayments((payRes.data ?? []) as Payment[]);
      setDocuments((docRes.data ?? []) as DocItem[]);
      setExceptions((excRes.data ?? []) as AgeException[]);
      setCoachLinks((linkRes.data ?? []) as CoachLink[]);
    }
    setLoading(false);
  }, [canManage, organizationId, tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Detect duplicate document_id across different registrations in the same tournament
  const duplicateDocuments = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const player of players) {
      const doc = player.document_id?.trim().toLowerCase();
      if (!doc) continue;
      const set = map.get(doc) ?? new Set();
      set.add(player.registration_id);
      map.set(doc, set);
    }
    return new Set([...map.entries()].filter(([, regs]) => regs.size > 1).map(([doc]) => doc));
  }, [players]);

  const feePerTeam = Number(
    tournament.registration_fee ??
      (tournament.settings as { registration?: { fee?: number } } | null)?.registration?.fee ??
      0,
  );
  const confirmedRegs = registrations.filter((r) => r.status === "confirmed");
  const expectedCollection = confirmedRegs.length * feePerTeam;
  const approvedCollection = payments.filter((p) => p.status === "approved").reduce((sum, p) => sum + Number(p.amount), 0);

  function isPlayerOutOfAge(player: Player): boolean {
    if (!tournament.birth_year_min && !tournament.birth_year_max) return false;
    if (!player.birth_date) return true;
    const year = new Date(player.birth_date).getUTCFullYear();
    if (tournament.birth_year_min && year < tournament.birth_year_min) return true;
    if (tournament.birth_year_max && year > tournament.birth_year_max) return true;
    return false;
  }

  async function registerTeam(event: FormEvent<HTMLFormElement>, existingTeamId?: string) {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    setSaving(true);
    setError("");
    setNotice("");
    const { error: rpcError } = await supabase.rpc("register_team_to_tournament", {
      p_tournament_id: tournament.id,
      p_team_id: existingTeamId ?? null,
      p_name: name || null,
      p_club: String(values.get("club") ?? "").trim() || null,
      p_city: String(values.get("city") ?? "").trim() || null,
      p_country: String(values.get("country") ?? "").trim() || null,
      p_coach_name: String(values.get("coach_name") ?? "").trim() || null,
      p_strength: 3,
    });
    if (rpcError) setError(rpcError.message);
    else {
      form.reset();
      setNotice(existingTeamId ? "Equipo inscrito al torneo." : "Equipo creado e inscrito al torneo.");
      await refresh();
    }
    setSaving(false);
  }

  async function importFromExcel(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const entries = await parseTeamsSpreadsheet(file);
      if (entries.length === 0) {
        setError("No se encontraron filas válidas (usa columna 'Equipo' o 'Nombre').");
        setSaving(false);
        return;
      }
      for (const entry of entries) {
        await supabase.rpc("register_team_to_tournament", {
          p_tournament_id: tournament.id,
          p_team_id: null,
          p_name: entry.name,
          p_club: entry.club || null,
          p_city: entry.city || null,
          p_country: entry.country || null,
          p_coach_name: entry.coachName || null,
          p_strength: entry.strength,
        });
      }
      setNotice(`${entries.length} equipos importados correctamente.`);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Error al leer el archivo Excel/CSV.");
    }
    setSaving(false);
  }

  async function createCoachLink(registrationId: string | null, label: string) {
    if (!supabase) return;
    setSaving(true);
    setError("");
    setNotice("");
    const { token, tokenHash } = await generateCoachToken();
    const rosterDeadline = (tournament.settings as { registration?: { rosterEditDeadline?: string | null } } | null)?.registration?.rosterEditDeadline;
    const expiresAt = rosterDeadline || tournament.registration_closes_at || null;

    const { error: rpcError } = await supabase.rpc("create_coach_access_link", {
      p_tournament_id: tournament.id,
      p_registration_id: registrationId,
      p_token_hash: tokenHash,
      p_label: label || "Enlace de entrenador",
      p_expires_at: expiresAt,
    });
    if (rpcError) setError(rpcError.message);
    else {
      const url = `${window.location.origin}${window.location.pathname}?coach=${token}`;
      const qr = await makeQrDataUrl(url);
      setGeneratedLink({ url, qr, label: label || "Enlace privado de inscripción" });
      setNotice("Enlace privado generado. Compártelo solo con el entrenador correspondiente.");
      await refresh();
    }
    setSaving(false);
  }

  async function revokeLink(linkId: string) {
    if (!supabase) return;
    setSaving(true);
    const { error: updateErr } = await supabase
      .from("coach_access_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", linkId);
    if (updateErr) setError(updateErr.message);
    else {
      setNotice("Enlace revocado.");
      await refresh();
    }
    setSaving(false);
  }

  async function updateRegistrationStatus(registrationId: string, status: string) {
    if (!supabase) return;
    const note = status === "rejected" ? window.prompt("Motivo de rechazo (opcional):") ?? "" : "";
    setSaving(true);
    setError("");
    setNotice("");
    const { error: rpcError } = await supabase.rpc("review_registration_status", {
      p_registration_id: registrationId,
      p_status: status,
      p_review_note: note || null,
    });
    if (rpcError) setError(rpcError.message);
    else {
      setNotice("Estado de inscripción actualizado.");
      await refresh();
    }
    setSaving(false);
  }

  async function approveAgeException(registrationId: string, player: Player) {
    if (!supabase) return;
    const reason = window.prompt(`Motivo de excepción de edad para ${player.full_name}:`);
    if (!reason || reason.trim().length < 3) return;
    setSaving(true);
    const { error: excErr } = await supabase.from("age_exceptions").upsert({
      registration_id: registrationId,
      player_id: player.id,
      tournament_id: tournament.id,
      reason: reason.trim(),
    });
    if (excErr) setError(excErr.message);
    else {
      setNotice(`Excepción de edad aprobada para ${player.full_name}.`);
      await refresh();
    }
    setSaving(false);
  }

  async function rateTeam(registration: Registration, strength: number) {
    if (!supabase || !canManage) return;
    setSaving(true);
    setError("");
    setNotice("");
    const { error: updateError } = await supabase.from("registrations").update({ strength }).eq("id", registration.id);
    if (updateError) setError(updateError.message);
    else {
      setRegistrations((items) => items.map((item) => (item.id === registration.id ? { ...item, strength } : item)));
      setNotice(`Nivel actualizado.`);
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
    setSaving(true);
    setError("");
    setNotice("");
    const { error: insertError } = await supabase.from("registration_players").insert({
      registration_id: registrationId,
      tournament_id: tournament.id,
      full_name: String(values.get("full_name") ?? "").trim(),
      jersey_number: Number(values.get("jersey_number")),
      position: String(values.get("position") ?? "") || null,
      is_captain: values.get("is_captain") === "on",
      is_libero: values.get("is_libero") === "on",
      birth_date: String(values.get("birth_date") ?? "") || null,
      document_id: String(values.get("document_id") ?? "").trim() || null,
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
    setSaving(true);
    const { error: deleteError } = await supabase.from("registration_players").delete().eq("id", player.id);
    if (deleteError) setError(deleteError.message);
    else {
      setNotice("Integrante retirada de la plantilla.");
      await refresh();
    }
    setSaving(false);
  }

  async function recordManualPayment(event: FormEvent<HTMLFormElement>, registrationId: string) {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    const { error: payErr } = await supabase.from("registration_payments").insert({
      registration_id: registrationId,
      tournament_id: tournament.id,
      amount: Number(values.get("amount") || feePerTeam || 0),
      method: String(values.get("method") || "efectivo"),
      reference: String(values.get("reference") || "").trim() || null,
      status: "approved",
      note: "Pago registrado manualmente por organización",
    });
    if (payErr) setError(payErr.message);
    else {
      await supabase.from("registrations").update({ payment_status: "approved" }).eq("id", registrationId);
      form.reset();
      setNotice("Pago registrado y aprobado.");
      await refresh();
    }
    setSaving(false);
  }

  async function reviewPayment(paymentId: string, status: "approved" | "rejected") {
    if (!supabase) return;
    const note = status === "rejected" ? window.prompt("Motivo de rechazo del comprobante:") ?? "" : "";
    setSaving(true);
    const { error: rpcErr } = await supabase.rpc("review_registration_payment", {
      p_payment_id: paymentId,
      p_status: status,
      p_note: note || null,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice(status === "approved" ? "Comprobante aprobado." : "Comprobante rechazado.");
      await refresh();
    }
    setSaving(false);
  }

  async function openPrivateFile(storagePath: string) {
    if (!supabase) return;
    const { data, error: signErr } = await supabase.storage.from("registration-files").createSignedUrl(storagePath, 120);
    if (signErr || !data?.signedUrl) {
      setError(signErr?.message ?? "No se pudo abrir el archivo privado.");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function toggleVerifyDoc(doc: DocItem) {
    if (!supabase) return;
    const { error: docErr } = await supabase
      .from("registration_documents")
      .update({ verified: !doc.verified, verified_at: !doc.verified ? new Date().toISOString() : null })
      .eq("id", doc.id);
    if (docErr) setError(docErr.message);
    else await refresh();
  }

  const registeredIds = new Set(registrations.map((registration) => registration.team_id));
  const availableTeams = teams.filter((team) => !registeredIds.has(team.id));
  const filteredRegs = registrations.filter((reg) => statusFilter === "all" || reg.status === statusFilter);

  return (
    <section className="panel team-management">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">INSCRIPCIONES, EDADES Y PAGOS</p>
          <h2>Equipos y plantillas</h2>
        </div>
        <div className="inline-actions">
          {canManage && (
            <>
              <label className="secondary-button file-button">
                Importar Excel/CSV
                <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => void importFromExcel(e)} />
              </label>
              <button
                className="secondary-button"
                type="button"
                disabled={saving}
                onClick={() => void createCoachLink(null, `Invitación abierta · ${tournament.name}`)}
              >
                ＋ Enlace nuevo equipo
              </button>
            </>
          )}
          <span className="count-badge">{registrations.length}</span>
        </div>
      </div>

      {canManage && (
        <div className="summary-metrics compact-metrics">
          <article><small>CONFIRMADOS</small><strong>{confirmedRegs.length}</strong></article>
          <article><small>POR REVISAR</small><strong>{registrations.filter((r) => r.status === "submitted" || r.status === "under_review").length}</strong></article>
          <article><small>RECAUDADO</small><strong>${approvedCollection.toFixed(2)}</strong></article>
          <article><small>ESPERADO</small><strong>${expectedCollection.toFixed(2)}</strong></article>
        </div>
      )}

      {generatedLink && (
        <div className="coach-link-banner">
          <img src={generatedLink.qr} alt="QR enlace de entrenador" width={96} height={96} />
          <div>
            <small>ENLACE PRIVADO DE ENTRENADOR (COPIAR O ESCANEAR)</small>
            <strong>{generatedLink.label}</strong>
            <code>{generatedLink.url}</code>
            <div className="inline-actions">
              <button className="secondary-button" type="button" onClick={() => void navigator.clipboard.writeText(generatedLink.url)}>Copiar enlace</button>
              <a className="secondary-button" href={generatedLink.qr} download="qr-inscripcion.png">Descargar QR</a>
              <button className="text-button" type="button" onClick={() => setGeneratedLink(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {duplicateDocuments.size > 0 && (
        <div className="notice notice-error">
          Alerta: documento(s) repetido(s) en más de un equipo: {[...duplicateDocuments].join(", ")}.
        </div>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}

      <div className="filter-pills">
        {[
          ["all", "Todos"],
          ["confirmed", "Confirmados"],
          ["submitted", "Enviados"],
          ["under_review", "En revisión"],
          ["waitlist", "Lista espera"],
          ["rejected", "Rechazados"],
        ].map(([key, label]) => (
          <button key={key} className={statusFilter === key ? "active" : ""} type="button" onClick={() => setStatusFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      {loading ? <p className="empty-copy">Cargando equipos…</p> : (
        <>
          <div className="registered-teams">
            {filteredRegs.length === 0 ? <p className="empty-copy">No hay equipos en esta vista.</p> : filteredRegs.map((registration) => {
              const team = teams.find((item) => item.id === registration.team_id);
              const roster = players.filter((player) => player.registration_id === registration.id);
              const regPayments = payments.filter((p) => p.registration_id === registration.id);
              const regDocs = documents.filter((d) => d.registration_id === registration.id);
              const expanded = openRoster === registration.id;
              const ageAlerts = roster.filter(
                (p) => isPlayerOutOfAge(p) && !exceptions.some((ex) => ex.registration_id === registration.id && ex.player_id === p.id),
              ).length;

              return (
                <article className="registered-team" key={registration.id}>
                  <div className="registered-team-top">
                    <button className="registered-team-heading" type="button" onClick={() => setOpenRoster(expanded ? "" : registration.id)} aria-expanded={expanded}>
                      <span className="tournament-icon">{team?.name.slice(0, 1).toUpperCase() ?? "V"}</span>
                      <span className="registered-team-name">
                        <strong>{team?.name ?? "Equipo"}</strong>
                        <small>{team?.club || team?.city || "Sin club"} · {t(`registrationStatuses.${registration.status}`, registration.status)} · Pago: {registration.payment_status}</small>
                      </span>
                      {ageAlerts > 0 && <span className="alert-pill">{ageAlerts} edad</span>}
                      <span className="team-roster-count">{canManage ? `${roster.length}/${maxPlayers} jug.` : "Inscrito"}</span>
                      <span className="step-arrow" aria-hidden="true">{expanded ? "−" : "+"}</span>
                    </button>
                    {canManage && (
                      <div className="team-row-controls">
                        <select
                          aria-label={`Estado de ${team?.name}`}
                          value={registration.status}
                          disabled={saving}
                          onChange={(e) => void updateRegistrationStatus(registration.id, e.target.value)}
                        >
                          <option value="draft">Borrador</option>
                          <option value="submitted">Enviada</option>
                          <option value="under_review">En revisión</option>
                          <option value="confirmed">Confirmada</option>
                          <option value="waitlist">Lista de espera</option>
                          <option value="rejected">Rechazada</option>
                        </select>
                        <div className="strength-rating" aria-label={`Nivel de ${team?.name ?? "equipo"}`}>
                          <small>NIVEL {registration.strength ?? "—"}</small>
                          <div>{[1, 2, 3, 4, 5].map((value) => (
                            <button className={value <= (registration.strength ?? 0) ? "is-filled" : ""} key={value} type="button" disabled={saving} onClick={() => void rateTeam(registration, value)}>
                              {value <= (registration.strength ?? 0) ? "★" : "☆"}
                            </button>
                          ))}</div>
                        </div>
                      </div>
                    )}
                  </div>

                  {expanded && canManage && (
                    <div className="roster-content">
                      <div className="inline-actions" style={{ marginBottom: 10 }}>
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={saving}
                          onClick={() => void createCoachLink(registration.id, `Portal · ${team?.name ?? "Equipo"}`)}
                        >
                          Generar enlace de edición (QR)
                        </button>
                        {coachLinks.filter((l) => l.registration_id === registration.id && !l.revoked_at).map((link) => (
                          <button key={link.id} className="text-button" type="button" onClick={() => void revokeLink(link.id)}>
                            Revocar enlace activo
                          </button>
                        ))}
                      </div>

                      <ul className="roster-list">
                        {roster.length === 0 ? <li className="roster-empty">Sin integrantes cargadas todavía.</li> : roster.map((player) => {
                          const outOfAge = isPlayerOutOfAge(player);
                          const hasExc = exceptions.some((ex) => ex.registration_id === registration.id && ex.player_id === player.id);
                          const isDupDoc = Boolean(player.document_id && duplicateDocuments.has(player.document_id.trim().toLowerCase()));
                          return (
                            <li key={player.id} className={outOfAge && !hasExc ? "age-warning-row" : ""}>
                              <span className="jersey-number">{player.jersey_number ?? "-"}</span>
                              <span className="player-name">
                                {player.full_name}
                                {player.is_captain && <b>CAP.</b>}
                                {player.is_libero && <b>L</b>}
                                {outOfAge && !hasExc && <b className="badge-danger">FUERA DE EDAD</b>}
                                {hasExc && <b className="badge-ok">EXCEPCIÓN</b>}
                                {isDupDoc && <b className="badge-danger">DOC DUPLICADO</b>}
                              </span>
                              <small>{positions.find(([value]) => value === player.position)?.[1] ?? "Puesto"} · {player.birth_date || "Sin nac."} {player.document_id ? `· ID ${player.document_id}` : ""}</small>
                              {outOfAge && !hasExc && (
                                <button className="text-button" type="button" onClick={() => void approveAgeException(registration.id, player)}>
                                  Aprobar excepción
                                </button>
                              )}
                              <button className="remove-player" type="button" disabled={saving} aria-label={`Retirar a ${player.full_name}`} onClick={() => void removePlayer(player)}>×</button>
                            </li>
                          );
                        })}
                      </ul>

                      <form className="player-form" onSubmit={(event) => void addPlayer(event, registration.id)}>
                        <h3>Plantilla · máximo {maxPlayers}</h3>
                        <div className="form-row"><label>Nombre<input name="full_name" required maxLength={120} /></label><label>Camiseta<input name="jersey_number" type="number" min="1" max="99" required /></label></div>
                        <div className="form-row"><label>Puesto<select name="position" defaultValue=""><option value="">Seleccionar</option>{positions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Fecha de nacimiento<input name="birth_date" type="date" /></label></div>
                        <div className="form-row"><label>Documento / Cédula<input name="document_id" maxLength={40} placeholder="Número de cédula" /></label><div className="checkbox-row"><label><input type="checkbox" name="is_captain" /> Capitana</label><label><input type="checkbox" name="is_libero" /> Líbero</label></div></div>
                        {roster.length < maxPlayers ? <button className="secondary-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Agregar integrante"}</button> : <p className="inline-note">Plantilla completa ({maxPlayers} integrantes).</p>}
                      </form>

                      <div className="subpanel-grid">
                        <div className="player-form">
                          <h3>Pagos y comprobantes</h3>
                          {regPayments.map((pay) => (
                            <div key={pay.id} className="payment-row">
                              <span>${Number(pay.amount).toFixed(2)} · {pay.method} {pay.reference ? `(${pay.reference})` : ""} · <strong>{pay.status}</strong></span>
                              <div className="inline-actions">
                                {pay.receipt_path && <button className="text-button" type="button" onClick={() => void openPrivateFile(pay.receipt_path!)}>Ver comprobante</button>}
                                {pay.status !== "approved" && <button className="secondary-button" type="button" onClick={() => void reviewPayment(pay.id, "approved")}>Aprobar</button>}
                                {pay.status !== "rejected" && <button className="text-button" type="button" onClick={() => void reviewPayment(pay.id, "rejected")}>Rechazar</button>}
                              </div>
                            </div>
                          ))}
                          <form className="inline-form" onSubmit={(e) => void recordManualPayment(e, registration.id)}>
                            <input name="amount" type="number" step="0.01" defaultValue={feePerTeam || 0} placeholder="Monto" required />
                            <select name="method" defaultValue="efectivo">
                              <option value="efectivo">Efectivo</option>
                              <option value="transferencia">Transferencia</option>
                              <option value="deposito">Depósito</option>
                            </select>
                            <input name="reference" placeholder="Referencia (opcional)" />
                            <button className="secondary-button" type="submit" disabled={saving}>Registrar pago</button>
                          </form>
                        </div>

                        <div className="player-form">
                          <h3>Documentos del equipo y cédulas</h3>
                          {regDocs.length === 0 ? <p className="empty-copy">Sin documentos adjuntos.</p> : regDocs.map((doc) => (
                            <div key={doc.id} className="payment-row">
                              <span>{doc.kind} · {doc.file_name || "archivo"}</span>
                              <div className="inline-actions">
                                <button className="text-button" type="button" onClick={() => void openPrivateFile(doc.storage_path)}>Ver</button>
                                <label className="checkbox-inline">
                                  <input type="checkbox" checked={doc.verified} onChange={() => void toggleVerifyDoc(doc)} /> Verificado
                                </label>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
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
                <div className="form-row"><label>Ciudad<input name="city" placeholder="Quito" /></label><label>País<input name="country" placeholder="Ecuador" /></label></div>
                <div className="form-row"><label>Entrenador/a<input name="coach_name" placeholder="Nombre del entrenador" /></label><div /></div>
                <button className="secondary-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Crear e inscribir"}</button>
              </form>
            </div>
          )}
        </>
      )}
    </section>
  );
}
