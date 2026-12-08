import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CLASSIFICATORY_BEST_OF_THREE, type Ruleset, type TieBreaker } from "@torneos/engine";
import { contrastRatio } from "../../lib/theme";
import { supabase } from "../../lib/supabase";
import type { RulesetRecord, TournamentRecord } from "./types";

type AuditEntry = {
  id: number;
  entity: string;
  action: string;
  reason: string | null;
  user_id: string | null;
  created_at: string;
};

type Props = {
  tournament: TournamentRecord;
  organizationId: string;
  canManage: boolean;
  onUpdated: (next: TournamentRecord) => void;
};

export default function AuditAndSettings({ tournament, organizationId, canManage, onUpdated }: Props) {
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [entityFilter, setEntityFilter] = useState("all");
  const [rulesets, setRulesets] = useState<RulesetRecord[]>([]);
  const [status, setStatus] = useState(tournament.status);
  const [birthMin, setBirthMin] = useState(tournament.birth_year_min ? String(tournament.birth_year_min) : "");
  const [birthMax, setBirthMax] = useState(tournament.birth_year_max ? String(tournament.birth_year_max) : "");
  const [allowOnline, setAllowOnline] = useState(tournament.allow_online_registration ?? true);
  const [hideMinorNames, setHideMinorNames] = useState(
    Boolean((tournament.settings as { publicHideMinorNames?: boolean } | null)?.publicHideMinorNames),
  );
  const themeObj = (tournament.theme ?? {}) as { displayName?: string; primaryColor?: string; accentColor?: string; welcomeText?: string; logoUrl?: string };
  const [displayName, setDisplayName] = useState(themeObj.displayName ?? tournament.name);
  const [primaryColor, setPrimaryColor] = useState(themeObj.primaryColor ?? "#1a4035");
  const [accentColor, setAccentColor] = useState(themeObj.accentColor ?? "#87a820");
  const [welcomeText, setWelcomeText] = useState(themeObj.welcomeText ?? "");
  const [logoUrl, setLogoUrl] = useState(themeObj.logoUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const [auditRes, ruleRes] = await Promise.all([
      canManage
        ? supabase.from("audit_log").select("id, entity, action, reason, user_id, created_at").eq("tournament_id", tournament.id).order("created_at", { ascending: false }).limit(100)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("rulesets").select("*").eq("org_id", organizationId).order("name"),
    ]);
    setAuditLogs((auditRes.data ?? []) as AuditEntry[]);
    setRulesets((ruleRes.data ?? []) as RulesetRecord[]);
  }, [canManage, organizationId, tournament.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    setSaving(true);
    setError("");
    setNotice("");
    const nextSettings = {
      ...(tournament.settings ?? {}),
      publicHideMinorNames: hideMinorNames,
    };
    const nextTheme = {
      displayName: displayName.trim() || tournament.name,
      primaryColor,
      accentColor,
      welcomeText: welcomeText.trim(),
      logoUrl: logoUrl.trim(),
    };
    const { data, error: updErr } = await supabase
      .from("tournaments")
      .update({
        status,
        birth_year_min: birthMin ? Number(birthMin) : null,
        birth_year_max: birthMax ? Number(birthMax) : null,
        allow_online_registration: allowOnline,
        theme: nextTheme,
        settings: nextSettings,
      })
      .eq("id", tournament.id)
      .select("*")
      .single();

    if (updErr) setError(updErr.message);
    else {
      onUpdated(data as TournamentRecord);
      setNotice("Ajustes e identidad visual guardados.");
      await refresh();
    }
    setSaving(false);
  }

  async function createCustomRuleset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const pointCapRaw = String(values.get("point_cap") ?? "").trim();
    const config: Ruleset = {
      ...CLASSIFICATORY_BEST_OF_THREE,
      name: String(values.get("name") ?? "").trim(),
      bestOf: Number(values.get("best_of") || 3) as 1 | 3 | 5,
      pointsToWin: Number(values.get("points_to_win") || 25),
      deciderPoints: Number(values.get("decider_points") || 15),
      pointCap: pointCapRaw ? Number(pointCapRaw) : null,
      matchDurationMin: Number(values.get("duration") || 40),
      restBetweenMatchesMin: Number(values.get("rest") || 30),
      tiebreakers: ["match_points", "set_ratio", "point_ratio", "head_to_head", "draw"] as TieBreaker[],
    };
    setSaving(true);
    const { error: insErr } = await supabase.from("rulesets").insert({
      org_id: organizationId,
      name: config.name,
      config,
      is_template: true,
    });
    if (insErr) setError(insErr.message);
    else {
      form.reset();
      setNotice("Reglamento guardado en tu organización.");
      await refresh();
    }
    setSaving(false);
  }

  const primaryContrast = contrastRatio(primaryColor, "#ffffff");
  const filteredAudit = auditLogs.filter((entry) => entityFilter === "all" || entry.entity === entityFilter);

  return (
    <div className="standings-stack">
      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">CONFIGURACIÓN, MARCA Y PRIVACIDAD</p><h2>Ajustes del torneo</h2></div>
        </div>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}

        <form className="form-stack" onSubmit={(e) => void saveSettings(e)}>
          <div className="form-row">
            <label>Estado del torneo
              <select value={status} disabled={!canManage} onChange={(e) => setStatus(e.target.value)}>
                <option value="draft">Borrador (vista pública oculta)</option>
                <option value="registration">Inscripciones abiertas</option>
                <option value="scheduled">Programado</option>
                <option value="in_progress">En juego</option>
                <option value="finished">Finalizado</option>
                <option value="archived">Archivado</option>
              </select>
            </label>
            <label>Nombre visible (marca del torneo)
              <input value={displayName} disabled={!canManage} onChange={(e) => setDisplayName(e.target.value)} />
            </label>
          </div>

          <div className="form-row">
            <label>Año nacimiento mín.<input type="number" value={birthMin} disabled={!canManage} onChange={(e) => setBirthMin(e.target.value)} /></label>
            <label>Año nacimiento máx.<input type="number" value={birthMax} disabled={!canManage} onChange={(e) => setBirthMax(e.target.value)} /></label>
          </div>

          <div className="form-row">
            <label>Color primario <input type="color" value={primaryColor} disabled={!canManage} onChange={(e) => setPrimaryColor(e.target.value)} /></label>
            <label>Color acento <input type="color" value={accentColor} disabled={!canManage} onChange={(e) => setAccentColor(e.target.value)} /></label>
          </div>
          {primaryContrast < 4.5 && (
            <p className="inline-note">Aviso de contraste: el color primario seleccionado es claro; la vista pública ajustará el texto automáticamente para mantener legibilidad.</p>
          )}

          <div className="form-row">
            <label>URL de logo (opcional)<input value={logoUrl} disabled={!canManage} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://..." /></label>
            <label>Mensaje de bienvenida público<input value={welcomeText} disabled={!canManage} onChange={(e) => setWelcomeText(e.target.value)} placeholder="Bienvenidos a la copa..." /></label>
          </div>

          <div className="checkbox-row">
            <label><input type="checkbox" checked={allowOnline} disabled={!canManage} onChange={(e) => setAllowOnline(e.target.checked)} /> Inscripción digital por enlace activa</label>
            <label><input type="checkbox" checked={hideMinorNames} disabled={!canManage} onChange={(e) => setHideMinorNames(e.target.checked)} /> Proteger nombres completos en vista pública (solo iniciales en premios)</label>
          </div>

          {canManage && <button className="primary-button compact-btn" type="submit" disabled={saving}>Guardar ajustes</button>}
        </form>
      </section>

      <section className="panel team-management">
        <div className="panel-heading">
          <div><p className="eyebrow">REGLAMENTOS REUTILIZABLES</p><h2>Plantillas de reglamento ({rulesets.length})</h2></div>
        </div>
        <ul className="roster-list" style={{ marginBottom: 14 }}>
          {rulesets.map((r) => (
            <li key={r.id}>
              <span className="player-name"><strong>{r.name}</strong></span>
              <small>Mejor de {r.config.bestOf} · {r.config.pointsToWin}/{r.config.deciderPoints} pts · {r.config.pointCap ? `Tope ${r.config.pointCap}` : "Sin tope"} · {r.config.matchDurationMin} min</small>
            </li>
          ))}
        </ul>
        {canManage && (
          <form className="player-form" onSubmit={(e) => void createCustomRuleset(e)}>
            <h3>Crear reglamento personalizado</h3>
            <div className="form-row">
              <label>Nombre<input name="name" required placeholder="Ej. Clasificatorio 20 pts tope 25" /></label>
              <label>Mejor de<select name="best_of" defaultValue="3"><option value="1">1 set</option><option value="3">3 sets</option><option value="5">5 sets</option></select></label>
            </div>
            <div className="form-row">
              <label>Puntos por set<input name="points_to_win" type="number" defaultValue="25" required /></label>
              <label>Set decisivo<input name="decider_points" type="number" defaultValue="15" required /></label>
            </div>
            <div className="form-row">
              <label>Tope opcional (vacío = sin tope)<input name="point_cap" type="number" placeholder="Ej. 30" /></label>
              <label>Duración est. (min)<input name="duration" type="number" defaultValue="40" required /></label>
            </div>
            <button className="secondary-button" type="submit" disabled={saving} style={{ marginTop: 10 }}>Guardar reglamento</button>
          </form>
        )}
      </section>

      {canManage && (
        <section className="panel team-management">
          <div className="panel-heading">
            <div><p className="eyebrow">TRAZABILIDAD TOTAL</p><h2>Historial de auditoría</h2></div>
            <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
              <option value="all">Todas las entidades</option>
              <option value="matches">Partidos</option>
              <option value="match_sets">Sets</option>
              <option value="registrations">Inscripciones</option>
              <option value="registration_payments">Pagos</option>
              <option value="tournaments">Torneo</option>
            </select>
          </div>
          {filteredAudit.length === 0 ? <p className="empty-copy">Sin registros para este filtro.</p> : (
            <div className="table-scroll">
              <table className="standings-table">
                <thead><tr><th>Fecha</th><th>Entidad</th><th>Acción</th><th>Motivo / Nota</th></tr></thead>
                <tbody>
                  {filteredAudit.map((row) => (
                    <tr key={row.id}>
                      <td><small>{new Date(row.created_at).toLocaleString("es")}</small></td>
                      <td>{row.entity}</td>
                      <td><span className="status-pill">{row.action}</span></td>
                      <td>{row.reason || "Cambio directo"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
