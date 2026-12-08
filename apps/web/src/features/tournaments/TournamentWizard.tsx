import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";

type VenueDraft = { key: string; name: string; city: string; address: string; courts: number };
type Gender = "F" | "M" | "X";
export type TournamentCreated = { id: string; name: string; category: string; gender: string; city: string | null; start_date: string | null; status: string; settings: Record<string, unknown> };

type Props = { organizationId: string; onClose: () => void; onCreated: (tournament: TournamentCreated) => void };

const initialVenue = (): VenueDraft => ({ key: crypto.randomUUID(), name: "Sede principal", city: "", address: "", courts: 1 });
const steps = ["Datos", "Sedes y canchas", "Inscripción", "Revisar"];

export default function TournamentWizard({ organizationId, onClose, onCreated }: Props) {
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [gender, setGender] = useState<Gender>("F");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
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

  const courtsTotal = venues.reduce((total, venue) => total + Number(venue.courts || 0), 0);

  function updateVenue(key: string, field: keyof VenueDraft, value: string | number) {
    setVenues((items) => items.map((venue) => venue.key === key ? { ...venue, [field]: value } : venue));
  }

  function canContinue(): boolean {
    if (step === 0 && (!name.trim() || !category.trim() || (endDate && startDate && endDate < startDate))) {
      setError("Completa el nombre y la categoría; revisa también el rango de fechas."); return false;
    }
    if (step === 1 && (!venues.length || venues.some((venue) => !venue.name.trim() || !Number.isInteger(Number(venue.courts)) || Number(venue.courts) < 1))) {
      setError("Cada sede necesita un nombre y al menos una cancha."); return false;
    }
    if (step === 2 && (!Number.isInteger(maxPlayers) || maxPlayers < 1 || maxPlayers > 30 || !Number.isInteger(maxTeams) || maxTeams < 2)) {
      setError("Define un cupo de al menos 2 equipos y entre 1 y 30 integrantes por equipo."); return false;
    }
    setError(""); return true;
  }

  async function createTournament(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canContinue()) return;
    const firstVenue = venues[0];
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
        fee: fee ? Number(fee) : 0,
        paymentInstructions: paymentInstructions.trim(),
      },
      groupDraw: { separateClubs: true, balanceByStrength: true, strengthScale: 5 },
    };
    setSaving(true); setError("");
    const { data, error: insertError } = await supabase.from("tournaments").insert({
      org_id: organizationId,
      name: name.trim(),
      slug: `${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString(36)}`,
      category: category.trim(), gender,
      venue: firstVenue.name.trim(),
      city: firstVenue.city.trim() || null,
      start_date: startDate || null,
      end_date: endDate || null,
      status: "draft",
      settings,
    }).select("id, name, category, gender, city, start_date, status, settings").single();
    if (insertError) { setError(insertError.message); setSaving(false); return; }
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
        <form onSubmit={(event) => step === 3 ? void createTournament(event) : (event.preventDefault(), canContinue() && setStep((value) => Math.min(value + 1, 3)))}>
          <div className="wizard-body">
            {step === 0 && <div className="wizard-section"><p className="eyebrow">01 / DATOS PRINCIPALES</p><h3>¿Qué torneo vamos a organizar?</h3><p className="section-description">Estos datos identifican la competencia para equipos y público.</p>
              <label>Nombre del torneo<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Copa de la Ciudad" /></label>
              <div className="form-row"><label>Categoría<input required value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Sub 16" /></label><label>Género<select value={gender} onChange={(event) => setGender(event.target.value as Gender)}><option value="F">Femenino</option><option value="M">Masculino</option><option value="X">Mixto</option></select></label></div>
              <div className="form-row"><label>Fecha de inicio<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>Fecha de cierre<input type="date" min={startDate || undefined} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></div>
            </div>}
            {step === 1 && <div className="wizard-section"><p className="eyebrow">02 / INFRAESTRUCTURA</p><h3>¿Dónde se juega?</h3><p className="section-description">Agrega todas las sedes. Cada una puede tener una cantidad diferente de canchas.</p>
              <div className="venue-list">{venues.map((venue, index) => <article className="venue-card" key={venue.key}><div className="venue-card-head"><span className="venue-index">SEDE 0{index + 1}</span>{venues.length > 1 && <button className="remove-venue" type="button" onClick={() => setVenues((items) => items.filter((item) => item.key !== venue.key))}>Quitar</button>}</div>
                <div className="form-row"><label>Nombre de la sede<input required value={venue.name} onChange={(event) => updateVenue(venue.key, "name", event.target.value)} placeholder="Coliseo principal" /></label><label>Ciudad<input value={venue.city} onChange={(event) => updateVenue(venue.key, "city", event.target.value)} placeholder="Quito" /></label></div>
                <div className="form-row"><label>Dirección<input value={venue.address} onChange={(event) => updateVenue(venue.key, "address", event.target.value)} placeholder="Calle y referencia" /></label><label>Número de canchas<input type="number" min="1" max="32" required value={venue.courts} onChange={(event) => updateVenue(venue.key, "courts", Number(event.target.value))} /></label></div>
              </article>)}</div>
              <button className="add-venue" type="button" onClick={() => setVenues((items) => [...items, { ...initialVenue(), name: "" }])}>＋ Agregar otra sede</button>
              <div className="courts-summary"><span>Capacidad operativa</span><strong>{venues.length} sedes · {courtsTotal} {courtsTotal === 1 ? "cancha" : "canchas"}</strong></div>
            </div>}
            {step === 2 && <div className="wizard-section"><p className="eyebrow">03 / INSCRIPCIÓN</p><h3>Define cupos y pagos.</h3><p className="section-description">El organizador puede cargar equipos manualmente. También podrás compartir un enlace de registro sin exigir cuenta al entrenador.</p>
              <label className="toggle-row"><span><strong>Habilitar inscripción por enlace</strong><small>El entrenador podrá registrar su equipo sin crear una cuenta.</small></span><input type="checkbox" checked={onlineRegistration} onChange={(event) => setOnlineRegistration(event.target.checked)} /></label>
              <div className="form-row"><label>Cupo de equipos<input type="number" min="2" max="64" value={maxTeams} onChange={(event) => setMaxTeams(Number(event.target.value))} /></label><label>Máximo de integrantes por equipo<input type="number" min="1" max="30" value={maxPlayers} onChange={(event) => setMaxPlayers(Number(event.target.value))} /><small>12 por defecto. Puedes cambiarlo para este torneo.</small></label></div>
              <div className="form-row"><label>Abre inscripciones<input type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} /></label><label>Cierra inscripciones<input type="datetime-local" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} /></label></div>
              <div className="form-row"><label>Último día para editar plantillas<input type="datetime-local" value={rosterDeadline} onChange={(event) => setRosterDeadline(event.target.value)} /></label><label>Cuota por equipo<input type="number" min="0" step="0.01" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0,00" /></label></div>
              <label>Instrucciones de pago<textarea rows={3} value={paymentInstructions} onChange={(event) => setPaymentInstructions(event.target.value)} placeholder="Banco, tipo y número de cuenta, titular…" /></label>
              <p className="inline-note">Los comprobantes se cargarán en un espacio privado y solo serán visibles para la organización.</p>
            </div>}
            {step === 3 && <div className="wizard-section"><p className="eyebrow">04 / CONFIRMACIÓN</p><h3>Un último vistazo.</h3><p className="section-description">Podrás cambiar estos datos después desde el torneo.</p>
              <div className="review-card"><div><small>TORNEO</small><strong>{name || "Sin nombre"}</strong><span>{category || "Categoría"} · {gender === "F" ? "Femenino" : gender === "M" ? "Masculino" : "Mixto"}</span></div><div><small>FECHAS</small><strong>{startDate || "Por definir"}{endDate ? ` — ${endDate}` : ""}</strong></div><div><small>SEDES Y CANCHAS</small>{venues.map((venue) => <span key={venue.key}>{venue.name || "Sede"} · {venue.courts} canchas{venue.city ? ` · ${venue.city}` : ""}</span>)}<strong>Total: {courtsTotal} canchas</strong></div><div><small>INSCRIPCIÓN</small><strong>{onlineRegistration ? "Enlace y alta manual" : "Alta manual"}</strong><span>Hasta {maxTeams} equipos · {maxPlayers} integrantes por equipo</span><span>{rosterDeadline ? `Plantillas editables hasta ${new Date(rosterDeadline).toLocaleString()}` : "Fecha límite de edición por definir"}</span></div><div><small>PAGO</small><strong>{fee ? `$${Number(fee).toFixed(2)} por equipo` : "Cuota por definir"}</strong><span>{paymentInstructions || "Sin instrucciones agregadas"}</span></div></div>
            </div>}
            {error && <div className="notice notice-error" role="alert">{error}</div>}
          </div>
          <footer className="wizard-footer"><button className="text-button" type="button" onClick={onClose} disabled={saving}>Cancelar</button><div>{step > 0 && <button className="secondary-button" type="button" onClick={() => { setError(""); setStep((value) => Math.max(0, value - 1)); }} disabled={saving}>Volver</button>}{step < 3 ? <button className="primary-button" type="button" onClick={() => canContinue() && setStep((value) => Math.min(value + 1, 3))}>Continuar <span aria-hidden="true">→</span></button> : <button className="primary-button" type="submit" disabled={saving}>{saving ? "Creando…" : "Crear torneo"}<span aria-hidden="true">↗</span></button>}</div></footer>
        </form>
      </section>
    </div>
  );
}
