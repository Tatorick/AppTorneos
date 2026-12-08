import { useEffect, useMemo, useState, type FormEvent } from "react";
import { RULESET_TEMPLATES, proposeFormats } from "@torneos/engine";
import { supabase } from "../../lib/supabase";
import type { TournamentRecord } from "./types";

type VenueDraft = { key: string; name: string; city: string; address: string; courts: number };
type Gender = "F" | "M" | "X";
export type TournamentCreated = TournamentRecord;

type Props = {
  organizationId: string;
  existingTournaments?: readonly TournamentRecord[];
  onClose: () => void;
  onCreated: (tournament: TournamentCreated) => void;
};

const initialVenue = (): VenueDraft => ({ key: crypto.randomUUID(), name: "Sede principal", city: "", address: "", courts: 2 });
const steps = ["Datos", "Formato y reglas", "Sedes y canchas", "Inscripción", "Revisar"];

export default function TournamentWizard({ organizationId, existingTournaments = [], onClose, onCreated }: Props) {
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [gender, setGender] = useState<Gender>("F");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [birthYearMin, setBirthYearMin] = useState("");
  const [birthYearMax, setBirthYearMax] = useState("");
  const [templateIdx, setTemplateIdx] = useState(0);
  const [availableHours, setAvailableHours] = useState(16);
  const [minMatchesPerTeam, setMinMatchesPerTeam] = useState(4);
  const [selectedFormatId, setSelectedFormatId] = useState("groups_playoffs");
  const [venues, setVenues] = useState<VenueDraft[]>([initialVenue()]);
  const [onlineRegistration, setOnlineRegistration] = useState(true);
  const [maxTeams, setMaxTeams] = useState(16);
  const [maxPlayers, setMaxPlayers] = useState(12);
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [rosterDeadline, setRosterDeadline] = useState("");
  const [fee, setFee] = useState("");
  const [paymentInstructions, setPaymentInstructions] = useState("");

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", handleKey);
    document.body.classList.add("modal-open");
    return () => { document.removeEventListener("keydown", handleKey); document.body.classList.remove("modal-open"); };
  }, [onClose, saving]);

  function applyDuplicate(sourceId: string) {
    setDuplicateId(sourceId);
    const source = existingTournaments.find((t) => t.id === sourceId);
    if (!source) return;
    setName(`${source.name} (Copia)`);
    setCategory(source.category);
    setGender((source.gender as Gender) || "F");
    setBirthYearMin(source.birth_year_min ? String(source.birth_year_min) : "");
    setBirthYearMax(source.birth_year_max ? String(source.birth_year_max) : "");
    const settings = source.settings as {
      venues?: Array<{ name: string; city?: string; address?: string; courts: number }>;
      registration?: { maxTeams?: number; maxPlayersPerTeam?: number; fee?: number; paymentInstructions?: string; allowOnlineRegistration?: boolean };
    };
    if (settings?.venues?.length) {
      setVenues(settings.venues.map((v) => ({ key: crypto.randomUUID(), name: v.name, city: v.city ?? "", address: v.address ?? "", courts: v.courts })));
    }
    if (settings?.registration) {
      setOnlineRegistration(settings.registration.allowOnlineRegistration ?? true);
      setMaxTeams(settings.registration.maxTeams ?? 16);
      setMaxPlayers(settings.registration.maxPlayersPerTeam ?? 12);
      setFee(settings.registration.fee ? String(settings.registration.fee) : "");
      setPaymentInstructions(settings.registration.paymentInstructions ?? "");
    }
  }

  const courtsTotal = venues.reduce((total, venue) => total + Number(venue.courts || 0), 0);
  const chosenRuleset = RULESET_TEMPLATES[templateIdx] ?? RULESET_TEMPLATES[0];

  const formatProposals = useMemo(
    () =>
      proposeFormats({
        teamCount: Math.max(4, maxTeams),
        courtCount: Math.max(1, courtsTotal),
        availableHours: Math.max(1, availableHours),
        minMatchesPerTeam: Math.max(1, minMatchesPerTeam),
        matchDurationMin: chosenRuleset.matchDurationMin,
      }),
    [availableHours, chosenRuleset.matchDurationMin, courtsTotal, maxTeams, minMatchesPerTeam],
  );

  function updateVenue(key: string, field: keyof VenueDraft, value: string | number) {
    setVenues((items) => items.map((venue) => venue.key === key ? { ...venue, [field]: value } : venue));
  }

  function canContinue(): boolean {
    if (step === 0 && (!name.trim() || !category.trim() || (endDate && startDate && endDate < startDate))) {
      setError("Completa el nombre y la categoría; revisa también el rango de fechas."); return false;
    }
    if (step === 2 && (!venues.length || venues.some((venue) => !venue.name.trim() || !Number.isInteger(Number(venue.courts)) || Number(venue.courts) < 1))) {
      setError("Cada sede necesita un nombre y al menos una cancha."); return false;
    }
    if (step === 3 && (!Number.isInteger(maxPlayers) || maxPlayers < 1 || maxPlayers > 30 || !Number.isInteger(maxTeams) || maxTeams < 2)) {
      setError("Define un cupo de al menos 2 equipos y entre 1 y 30 integrantes por equipo."); return false;
    }
    setError(""); return true;
  }

  async function createTournament(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canContinue()) return;
    const firstVenue = venues[0];
    const parsedFee = fee ? Number(fee) : 0;
    const settings = {
      venues: venues.map(({ key, ...venue }) => ({ ...venue, courts: Number(venue.courts) })),
      registration: {
        allowOnlineRegistration: onlineRegistration,
        allowManualRegistration: true,
        maxTeams,
        maxPlayersPerTeam: maxPlayers,
        opensAt: opensAt ? new Date(opensAt).toISOString() : null,
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        rosterEditDeadline: rosterDeadline ? new Date(rosterDeadline).toISOString() : null,
        fee: parsedFee,
        paymentInstructions: paymentInstructions.trim(),
      },
      formatProposalId: selectedFormatId,
      groupDraw: { separateClubs: true, balanceByStrength: true, strengthScale: 5 },
    };

    setSaving(true); setError("");

    // 1. Ensure default ruleset exists for org
    const { data: rulesetRow, error: rulesetError } = await supabase
      .from("rulesets")
      .insert({
        org_id: organizationId,
        name: chosenRuleset.name,
        config: chosenRuleset,
        is_template: false,
      })
      .select("id")
      .single();

    if (rulesetError) { setError(rulesetError.message); setSaving(false); return; }

    // 2. Insert tournament
    const { data, error: insertError } = await supabase.from("tournaments").insert({
      org_id: organizationId,
      name: name.trim(),
      slug: `${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString(36)}`,
      category: category.trim(),
      gender,
      venue: firstVenue.name.trim(),
      city: firstVenue.city.trim() || null,
      start_date: startDate || null,
      end_date: endDate || null,
      status: "draft",
      default_ruleset_id: rulesetRow.id,
      birth_year_min: birthYearMin ? Number(birthYearMin) : null,
      birth_year_max: birthYearMax ? Number(birthYearMax) : null,
      registration_opens_at: opensAt ? new Date(opensAt).toISOString() : null,
      registration_closes_at: closesAt ? new Date(closesAt).toISOString() : null,
      max_teams: maxTeams,
      registration_fee: parsedFee,
      payment_instructions: paymentInstructions.trim() || null,
      allow_online_registration: onlineRegistration,
      settings,
    }).select("*").single();

    if (insertError) { setError(insertError.message); setSaving(false); return; }

    // 3. Create real courts rows
    const courtsPayload: Array<{ name: string; venue_name: string; position: number; active: boolean }> = [];
    let pos = 1;
    for (const venue of venues) {
      for (let c = 1; c <= Number(venue.courts); c += 1) {
        courtsPayload.push({
          name: venues.length > 1 ? `${venue.name.trim()} · Cancha ${c}` : `Cancha ${c}`,
          venue_name: venue.name.trim(),
          position: pos,
          active: true,
        });
        pos += 1;
      }
    }
    await supabase.rpc("sync_tournament_courts", { p_tournament_id: data.id, p_courts: courtsPayload });

    onCreated(data as TournamentCreated);
    setSaving(false);
  }

  return (
    <div className="wizard-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section className="wizard-modal" role="dialog" aria-modal="true" aria-labelledby="wizard-title">
        <header className="wizard-header">
          <div><p className="eyebrow"><span className="eyebrow-dot" /> NUEVO TORNEO</p><h2 id="wizard-title">Construyamos tu torneo.</h2></div>
          <button className="modal-close" type="button" onClick={onClose} disabled={saving} aria-label="Cerrar">×</button>
        </header>
        <nav className="wizard-steps" aria-label="Pasos de creación">
          {steps.map((label, index) => <div className={`wizard-step${index === step ? " is-current" : index < step ? " is-done" : ""}`} key={label}><span>{index < step ? "✓" : `0${index + 1}`}</span><small>{label}</small></div>)}
        </nav>
        <form onSubmit={(event) => step === 4 ? void createTournament(event) : (event.preventDefault(), canContinue() && setStep((value) => Math.min(value + 1, 4)))}>
          <div className="wizard-body">
            {step === 0 && <div className="wizard-section"><p className="eyebrow">01 / DATOS PRINCIPALES</p><h3>¿Qué torneo vamos a organizar?</h3><p className="section-description">Estos datos identifican la competencia y validan edades en la inscripción.</p>
              {existingTournaments.length > 0 && (
                <label>Duplicar configuración desde un torneo anterior (opcional)
                  <select value={duplicateId} onChange={(e) => applyDuplicate(e.target.value)}>
                    <option value="">Empezar desde cero</option>
                    {existingTournaments.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.category})</option>)}
                  </select>
                </label>
              )}
              <label>Nombre del torneo<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Copa de la Ciudad" /></label>
              <div className="form-row"><label>Categoría<input required value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Sub 16" /></label><label>Género<select value={gender} onChange={(event) => setGender(event.target.value as Gender)}><option value="F">Femenino</option><option value="M">Masculino</option><option value="X">Mixto</option></select></label></div>
              <div className="form-row"><label>Fecha de inicio<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>Fecha de cierre<input type="date" min={startDate || undefined} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></div>
              <div className="form-row"><label>Año nacimiento mínimo (opcional)<input type="number" min="1950" max="2025" value={birthYearMin} onChange={(e) => setBirthYearMin(e.target.value)} placeholder="Ej. 2010" /></label><label>Año nacimiento máximo (opcional)<input type="number" min="1950" max="2025" value={birthYearMax} onChange={(e) => setBirthYearMax(e.target.value)} placeholder="Ej. 2012" /></label></div>
            </div>}

            {step === 1 && <div className="wizard-section"><p className="eyebrow">02 / REGLAMENTO Y ASISTENTE DE FORMATO</p><h3>Reglas FIVB y tiempos estimados.</h3><p className="section-description">Elige el reglamento base y simula escenarios de tiempo antes de abrir inscripciones.</p>
              <label>Plantilla de reglamento por defecto
                <select value={templateIdx} onChange={(e) => setTemplateIdx(Number(e.target.value))}>
                  {RULESET_TEMPLATES.map((tpl, idx) => <option key={tpl.name} value={idx}>{tpl.name} · Mejor de {tpl.bestOf} ({tpl.pointsToWin}/{tpl.deciderPoints} pts, {tpl.matchDurationMin} min)</option>)}
                </select>
              </label>
              <div className="form-row">
                <label>Horas totales disponibles por cancha<input type="number" min="2" max="80" value={availableHours} onChange={(e) => setAvailableHours(Number(e.target.value))} /></label>
                <label>Partidos mínimos por equipo<input type="number" min="1" max="15" value={minMatchesPerTeam} onChange={(e) => setMinMatchesPerTeam(Number(e.target.value))} /></label>
              </div>
              <div className="advisor-list">
                {formatProposals.slice(0, 3).map((proposal) => (
                  <label key={proposal.id} className={`advisor-card${selectedFormatId === proposal.id ? " is-selected" : ""}`}>
                    <input type="radio" name="formatProposal" checked={selectedFormatId === proposal.id} onChange={() => setSelectedFormatId(proposal.id)} />
                    <div>
                      <strong>{proposal.name}</strong>
                      <small>{proposal.summary}</small>
                      <div className="advisor-metrics">
                        <span>{proposal.totalMatches} partidos</span>
                        <span>{proposal.minMatchesPerTeam}–{proposal.maxMatchesPerTeam} PJ/equipo</span>
                        <span>Opt: {proposal.estimate.scenarios[0].hoursPerCourt}h · Norm: {proposal.estimate.scenarios[1].hoursPerCourt}h · Pes: {proposal.estimate.scenarios[2].hoursPerCourt}h/cancha</span>
                      </div>
                      {proposal.suggestion && <p className="inline-note">{proposal.suggestion}</p>}
                    </div>
                  </label>
                ))}
              </div>
            </div>}

            {step === 2 && <div className="wizard-section"><p className="eyebrow">03 / INFRAESTRUCTURA</p><h3>¿Dónde se juega?</h3><p className="section-description">Agrega todas las sedes. Se crearán las canchas operativas automáticamente.</p>
              <div className="venue-list">{venues.map((venue, index) => <article className="venue-card" key={venue.key}><div className="venue-card-head"><span className="venue-index">SEDE 0{index + 1}</span>{venues.length > 1 && <button className="remove-venue" type="button" onClick={() => setVenues((items) => items.filter((item) => item.key !== venue.key))}>Quitar</button>}</div>
                <div className="form-row"><label>Nombre de la sede<input required value={venue.name} onChange={(event) => updateVenue(venue.key, "name", event.target.value)} placeholder="Coliseo principal" /></label><label>Ciudad<input value={venue.city} onChange={(event) => updateVenue(venue.key, "city", event.target.value)} placeholder="Quito" /></label></div>
                <div className="form-row"><label>Dirección<input value={venue.address} onChange={(event) => updateVenue(venue.key, "address", event.target.value)} placeholder="Calle y referencia" /></label><label>Número de canchas<input type="number" min="1" max="32" required value={venue.courts} onChange={(event) => updateVenue(venue.key, "courts", Number(event.target.value))} /></label></div>
              </article>)}</div>
              <button className="add-venue" type="button" onClick={() => setVenues((items) => [...items, { ...initialVenue(), name: "" }])}>＋ Agregar otra sede</button>
              <div className="courts-summary"><span>Capacidad operativa</span><strong>{venues.length} sedes · {courtsTotal} {courtsTotal === 1 ? "cancha" : "canchas"}</strong></div>
            </div>}

            {step === 3 && <div className="wizard-section"><p className="eyebrow">04 / INSCRIPCIÓN</p><h3>Define cupos y pagos.</h3><p className="section-description">El organizador puede cargar equipos manualmente y compartir enlaces privados sin exigir cuenta al entrenador.</p>
              <label className="toggle-row"><span><strong>Habilitar inscripción por enlace</strong><small>El entrenador podrá registrar su equipo, plantilla y comprobante desde su enlace privado.</small></span><input type="checkbox" checked={onlineRegistration} onChange={(event) => setOnlineRegistration(event.target.checked)} /></label>
              <div className="form-row"><label>Cupo de equipos<input type="number" min="2" max="64" value={maxTeams} onChange={(event) => setMaxTeams(Number(event.target.value))} /></label><label>Máximo de integrantes por equipo<input type="number" min="1" max="30" value={maxPlayers} onChange={(event) => setMaxPlayers(Number(event.target.value))} /><small>12 por defecto. Editable por torneo.</small></label></div>
              <div className="form-row"><label>Abre inscripciones<input type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} /></label><label>Cierra inscripciones<input type="datetime-local" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} /></label></div>
              <div className="form-row"><label>Último día para editar plantillas<input type="datetime-local" value={rosterDeadline} onChange={(event) => setRosterDeadline(event.target.value)} /></label><label>Cuota por equipo<input type="number" min="0" step="0.01" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0.00" /></label></div>
              <label>Instrucciones de pago<textarea rows={3} value={paymentInstructions} onChange={(event) => setPaymentInstructions(event.target.value)} placeholder="Banco, tipo y número de cuenta, titular…" /></label>
            </div>}

            {step === 4 && <div className="wizard-section"><p className="eyebrow">05 / CONFIRMACIÓN</p><h3>Un último vistazo.</h3><p className="section-description">Podrás editar cualquiera de estos ajustes desde el torneo.</p>
              <div className="review-card">
                <div><small>TORNEO</small><strong>{name || "Sin nombre"}</strong><span>{category || "Categoría"} · {gender === "F" ? "Femenino" : gender === "M" ? "Masculino" : "Mixto"}{birthYearMin || birthYearMax ? ` · Nacidas ${birthYearMin || "?"}–${birthYearMax || "?"}` : ""}</span></div>
                <div><small>REGLAMENTO</small><strong>{chosenRuleset.name}</strong><span>Mejor de {chosenRuleset.bestOf} · {chosenRuleset.pointsToWin}/{chosenRuleset.deciderPoints} pts</span></div>
                <div><small>SEDES Y CANCHAS</small>{venues.map((venue) => <span key={venue.key}>{venue.name || "Sede"} · {venue.courts} canchas{venue.city ? ` · ${venue.city}` : ""}</span>)}<strong>Total: {courtsTotal} canchas</strong></div>
                <div><small>INSCRIPCIÓN Y PAGO</small><strong>{onlineRegistration ? "Enlace privado y alta manual" : "Solo alta manual"}</strong><span>Hasta {maxTeams} equipos · {maxPlayers} integrantes · {fee ? `$${Number(fee).toFixed(2)}` : "Sin cuota definida"}</span></div>
              </div>
            </div>}
            {error && <div className="notice notice-error" role="alert">{error}</div>}
          </div>
          <footer className="wizard-footer"><button className="text-button" type="button" onClick={onClose} disabled={saving}>Cancelar</button><div>{step > 0 && <button className="secondary-button" type="button" onClick={() => { setError(""); setStep((value) => Math.max(0, value - 1)); }} disabled={saving}>Volver</button>}{step < 4 ? <button className="primary-button" type="button" onClick={() => canContinue() && setStep((value) => Math.min(value + 1, 4))}>Continuar <span aria-hidden="true">→</span></button> : <button className="primary-button" type="submit" disabled={saving}>{saving ? "Creando…" : "Crear torneo"}<span aria-hidden="true">↗</span></button>}</div></footer>
        </form>
      </section>
    </div>
  );
}
