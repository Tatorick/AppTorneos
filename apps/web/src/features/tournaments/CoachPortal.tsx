import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { t } from "../../i18n";
import { isSupabaseConfigured, supabase } from "../../lib/supabase";
import { getTournamentThemeVars, type TournamentTheme } from "../../lib/theme";
import { sha256Hex } from "../../lib/tokens";

interface PortalPayload {
  link: { id: string; expires_at: string | null; label: string | null };
  tournament: {
    id: string;
    name: string;
    slug: string;
    category: string;
    gender: string;
    start_date: string | null;
    birth_year_min: number | null;
    birth_year_max: number | null;
    registration_fee: number;
    payment_instructions: string | null;
    max_players: number;
    roster_edit_deadline: string | null;
    theme: TournamentTheme | null;
  };
  registration: { id: string; status: string; payment_status: string; coach_email: string | null; submitted_at: string | null } | null;
  team: { id: string; name: string; club: string | null; city: string | null; country: string | null; coach_name: string | null } | null;
  players: Array<{
    id?: string;
    full_name: string;
    jersey_number: number | null;
    position: string | null;
    is_captain: boolean;
    is_libero: boolean;
    birth_date: string | null;
    document_id: string | null;
  }>;
  payments: Array<{ id: string; amount: number; method: string; reference: string | null; status: string; note: string | null; created_at: string }>;
  documents: Array<{ id: string; kind: string; file_name: string | null; verified: boolean }>;
}

type Props = { token: string };

export default function CoachPortal({ token }: Props) {
  const [tokenHash, setTokenHash] = useState("");
  const [data, setData] = useState<PortalPayload | null>(null);
  const [teamName, setTeamName] = useState("");
  const [club, setClub] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [coachName, setCoachName] = useState("");
  const [coachEmail, setCoachEmail] = useState("");
  const [players, setPlayers] = useState<PortalPayload["players"]>([]);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPortal = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) { setLoading(false); return; }
    setLoading(true);
    setError("");
    const hash = await sha256Hex(token);
    setTokenHash(hash);
    const { data: rpcData, error: rpcErr } = await supabase.rpc("get_coach_portal", { p_token_hash: hash });
    if (rpcErr) {
      setError(rpcErr.message);
      setData(null);
    } else if (rpcData) {
      const payload = rpcData as PortalPayload;
      setData(payload);
      setTeamName(payload.team?.name ?? "");
      setClub(payload.team?.club ?? "");
      setCity(payload.team?.city ?? "");
      setCountry(payload.team?.country ?? "");
      setCoachName(payload.team?.coach_name ?? "");
      setCoachEmail(payload.registration?.coach_email ?? "");
      setPlayers(payload.players ?? []);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  function isOutOfAge(birthDate: string | null): boolean {
    if (!data) return false;
    const { birth_year_min, birth_year_max } = data.tournament;
    if (!birth_year_min && !birth_year_max) return false;
    if (!birthDate) return false;
    const year = new Date(birthDate).getUTCFullYear();
    if (birth_year_min && year < birth_year_min) return true;
    if (birth_year_max && year > birth_year_max) return true;
    return false;
  }

  function addBlankPlayer() {
    if (!data) return;
    if (players.length >= data.tournament.max_players) {
      setError(`Máximo ${data.tournament.max_players} integrantes permitidas.`);
      return;
    }
    setPlayers((prev) => [
      ...prev,
      { full_name: "", jersey_number: prev.length + 1, position: "outside", is_captain: false, is_libero: false, birth_date: "", document_id: "" },
    ]);
  }

  async function saveRegistration(submit: boolean) {
    if (!supabase || !tokenHash) return;
    if (!teamName.trim()) { setError("Ingresa el nombre del equipo."); return; }
    setSaving(true);
    setError("");
    setNotice("");
    const { data: updated, error: rpcErr } = await supabase.rpc("upsert_coach_registration", {
      p_token_hash: tokenHash,
      p_team: { name: teamName.trim(), club, city, country, coach_name: coachName },
      p_players: players.filter((p) => p.full_name.trim()),
      p_coach_email: coachEmail.trim() || null,
      p_submit: submit,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setData(updated as PortalPayload);
      setNotice(submit ? "Inscripción enviada para revisión de la organización." : "Borrador guardado.");
    }
    setSaving(false);
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !tokenHash || !data?.registration) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setNotice("");

    let receiptPath: string | null = null;
    if (receiptFile) {
      const ext = receiptFile.name.split(".").pop() || "jpg";
      receiptPath = `coach-uploads/${tokenHash}/receipt-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("registration-files").upload(receiptPath, receiptFile);
      if (upErr) { setError(upErr.message); setSaving(false); return; }
    }

    const { error: rpcErr } = await supabase.rpc("submit_coach_payment", {
      p_token_hash: tokenHash,
      p_amount: Number(values.get("amount") || data.tournament.registration_fee || 0),
      p_method: String(values.get("method") || "transferencia"),
      p_reference: String(values.get("reference") || "").trim() || null,
      p_receipt_path: receiptPath,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      form.reset();
      setReceiptFile(null);
      setNotice("Comprobante enviado correctamente.");
      await loadPortal();
    }
    setSaving(false);
  }

  async function uploadTeamDocument(event: ChangeEvent<HTMLInputElement>, kind: "roster_sheet" | "id_card") {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase || !tokenHash || !data?.registration) return;
    setSaving(true);
    setError("");
    const ext = file.name.split(".").pop() || "pdf";
    const path = `coach-uploads/${tokenHash}/${kind}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("registration-files").upload(path, file);
    if (upErr) { setError(upErr.message); setSaving(false); return; }
    const { error: docErr } = await supabase.rpc("add_coach_document", {
      p_token_hash: tokenHash,
      p_player_id: null,
      p_kind: kind,
      p_storage_path: path,
      p_file_name: file.name,
    });
    if (docErr) setError(docErr.message);
    else {
      setNotice("Documento cargado en el expediente privado del equipo.");
      await loadPortal();
    }
    setSaving(false);
  }

  if (loading) return <main className="auth-shell"><div className="loading-card">Validando enlace de inscripción…</div></main>;

  if (!data) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow"><span className="eyebrow-dot" /> PORTAL DE ENTRENADOR</p>
          <h1>Enlace no disponible.</h1>
          <p className="section-description">{error || "Este enlace ha expirado, fue revocado o es inválido."}</p>
        </section>
      </main>
    );
  }

  const themeVars = getTournamentThemeVars(data.tournament.theme);
  const deadlinePassed = Boolean(data.tournament.roster_edit_deadline && new Date() > new Date(data.tournament.roster_edit_deadline));

  return (
    <main className="workspace-shell" style={themeVars as React.CSSProperties}>
      <header className="topbar">
        <a className="wordmark" href="?"><span className="brand-mark">C</span><span>cancha<span className="wordmark-period">.</span></span></a>
        <span className="topbar-note">PORTAL DEL ENTRENADOR · SIN CUENTA</span>
      </header>

      <section className="public-hero-banner">
        <div>
          <p className="eyebrow">INSCRIPCIÓN OFICIAL</p>
          <h1>{data.tournament.theme?.displayName || data.tournament.name}</h1>
          <p>{data.tournament.category} · {data.tournament.start_date || "Fecha por definir"}</p>
          {(data.tournament.birth_year_min || data.tournament.birth_year_max) && (
            <small>Años de nacimiento permitidos: {data.tournament.birth_year_min || "?"} – {data.tournament.birth_year_max || "?"}</small>
          )}
        </div>
        <div>
          <span className="status-pill">
            Estado: {data.registration ? t(`registrationStatuses.${data.registration.status}`, data.registration.status) : "Nuevo registro"}
          </span>
          {data.tournament.slug && (
            <a className="secondary-button" style={{ marginTop: 10, display: "inline-flex", alignItems: "center" }} href={`?torneo=${data.tournament.slug}`}>
              Ver calendario y tablas ↗
            </a>
          )}
        </div>
      </section>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {deadlinePassed && <div className="notice notice-error">El plazo para editar la plantilla ha finalizado. Modo solo lectura.</div>}

      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">01 / DATOS DEL EQUIPO Y PLANTILLA</p><h2>{teamName || "Registra tu equipo"}</h2></div>
          <span className="count-badge">{players.length}/{data.tournament.max_players}</span>
        </div>

        <div className="form-stack">
          <div className="form-row">
            <label>Nombre del equipo<input value={teamName} disabled={deadlinePassed} required onChange={(e) => setTeamName(e.target.value)} /></label>
            <label>Club<input value={club} disabled={deadlinePassed} onChange={(e) => setClub(e.target.value)} /></label>
          </div>
          <div className="form-row">
            <label>Ciudad<input value={city} disabled={deadlinePassed} onChange={(e) => setCity(e.target.value)} /></label>
            <label>País<input value={country} disabled={deadlinePassed} onChange={(e) => setCountry(e.target.value)} /></label>
          </div>
          <div className="form-row">
            <label>Entrenador/a<input value={coachName} disabled={deadlinePassed} onChange={(e) => setCoachName(e.target.value)} /></label>
            <label>Correo de contacto (opcional, no crea cuenta)<input type="email" value={coachEmail} disabled={deadlinePassed} onChange={(e) => setCoachEmail(e.target.value)} /></label>
          </div>
        </div>

        <div className="player-form" style={{ marginTop: 16 }}>
          <div className="panel-heading" style={{ marginBottom: 10 }}>
            <h3>Jugadoras ({players.length} / {data.tournament.max_players})</h3>
            {!deadlinePassed && <button className="secondary-button" type="button" onClick={addBlankPlayer}>＋ Agregar jugadora</button>}
          </div>
          {players.map((p, idx) => {
            const outAge = isOutOfAge(p.birth_date);
            return (
              <div key={idx} className={`coach-player-row${outAge ? " age-warning-row" : ""}`}>
                <input placeholder="Nombre completo" value={p.full_name} disabled={deadlinePassed} onChange={(e) => setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, full_name: e.target.value } : x)))} />
                <input type="number" min="1" max="99" placeholder="#" value={p.jersey_number ?? ""} disabled={deadlinePassed} onChange={(e) => setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, jersey_number: Number(e.target.value) } : x)))} />
                <select value={p.position ?? ""} disabled={deadlinePassed} onChange={(e) => setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, position: e.target.value } : x)))}>
                  <option value="">Puesto</option>
                  <option value="setter">Armadora</option>
                  <option value="outside">Punta</option>
                  <option value="opposite">Opuesta</option>
                  <option value="middle">Central</option>
                  <option value="libero">Líbero</option>
                </select>
                <input type="date" value={p.birth_date ?? ""} disabled={deadlinePassed} onChange={(e) => setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, birth_date: e.target.value } : x)))} />
                <input placeholder="Cédula/ID" value={p.document_id ?? ""} disabled={deadlinePassed} onChange={(e) => setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, document_id: e.target.value } : x)))} />
                {outAge && <span className="badge-danger">Fuera de rango de edad</span>}
                {!deadlinePassed && <button className="remove-player" type="button" onClick={() => setPlayers((prev) => prev.filter((_, i) => i !== idx))}>×</button>}
              </div>
            );
          })}
        </div>

        {!deadlinePassed && (
          <div className="inline-actions" style={{ marginTop: 14 }}>
            <button className="secondary-button" type="button" disabled={saving} onClick={() => void saveRegistration(false)}>Guardar borrador</button>
            <button className="primary-button compact-btn" type="button" disabled={saving} onClick={() => void saveRegistration(true)}>Enviar inscripción ↗</button>
          </div>
        )}
      </section>

      {data.registration && (
        <section className="panel team-management">
          <div className="panel-heading">
            <div><p className="eyebrow">02 / PAGOS Y DOCUMENTOS</p><h2>Comprobante de inscripción</h2></div>
            <span className="status-pill">Pago: {data.registration.payment_status}</span>
          </div>
          <p className="inline-note">
            Cuota: <strong>${Number(data.tournament.registration_fee || 0).toFixed(2)}</strong> · {data.tournament.payment_instructions || "Consulta instrucciones con la organización."}
          </p>

          <form className="player-form" onSubmit={(e) => void submitPayment(e)}>
            <h3>Subir comprobante de pago</h3>
            <div className="form-row">
              <label>Monto<input name="amount" type="number" step="0.01" defaultValue={data.tournament.registration_fee || 0} required /></label>
              <label>Método<select name="method" defaultValue="transferencia"><option value="transferencia">Transferencia</option><option value="deposito">Depósito</option><option value="efectivo">Efectivo</option></select></label>
            </div>
            <div className="form-row">
              <label>N.º de comprobante / referencia<input name="reference" placeholder="Ej. 0045912" /></label>
              <label>Archivo de comprobante (imagen o PDF)<input type="file" accept="image/*,.pdf" onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)} /></label>
            </div>
            <button className="secondary-button" type="submit" disabled={saving} style={{ marginTop: 10 }}>Enviar comprobante</button>
          </form>

          {data.payments.length > 0 && (
            <ul className="roster-list" style={{ marginTop: 12 }}>
              {data.payments.map((p) => (
                <li key={p.id}>
                  <span>${Number(p.amount).toFixed(2)} · {p.method} {p.reference ? `(${p.reference})` : ""}</span>
                  <span className="status-pill">{p.status}</span>
                  {p.note && <small>{p.note}</small>}
                </li>
              ))}
            </ul>
          )}

          <div className="inline-actions" style={{ marginTop: 14 }}>
            <label className="secondary-button file-button">
              Subir planilla del club (PDF/Imagen)
              <input type="file" accept="image/*,.pdf" hidden onChange={(e) => void uploadTeamDocument(e, "roster_sheet")} />
            </label>
            <label className="secondary-button file-button">
              Subir cédula / documento
              <input type="file" accept="image/*,.pdf" hidden onChange={(e) => void uploadTeamDocument(e, "id_card")} />
            </label>
          </div>
          {data.documents.length > 0 && (
            <ul className="roster-list" style={{ marginTop: 10 }}>
              {data.documents.map((d) => (
                <li key={d.id}><span>{d.kind} · {d.file_name || "archivo"}</span><span className="status-pill">{d.verified ? "Verificado ✓" : "Pendiente"}</span></li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
