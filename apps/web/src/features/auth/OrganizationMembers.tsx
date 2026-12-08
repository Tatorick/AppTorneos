import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";

type Member = { user_id: string; email: string; role: "owner" | "organizer" | "scorer" | "viewer"; created_at: string };
type Props = { organizationId: string; role: string };

const roleNames: Record<Member["role"], string> = {
  owner: "Propietario",
  organizer: "Organizador",
  scorer: "Mesa de control",
  viewer: "Solo lectura",
};

export default function OrganizationMembers({ organizationId, role }: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canViewMembers = role === "owner" || role === "organizer";

  const refresh = useCallback(async () => {
    if (!supabase || !canViewMembers) { setLoading(false); return; }
    setLoading(true);
    const { data, error: queryError } = await supabase.rpc("list_org_members", { p_org_id: organizationId });
    if (queryError) setError(queryError.code === "PGRST202" ? "Aplica la migración de gestión de equipos y roles en Supabase para habilitar este panel." : queryError.message);
    else setMembers((data ?? []) as Member[]);
    setLoading(false);
  }, [canViewMembers, organizationId]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true); setError(""); setNotice("");
    const { error: rpcError } = await supabase.rpc("add_existing_org_member", {
      p_org_id: organizationId,
      p_email: String(values.get("email") ?? "").trim(),
      p_role: String(values.get("role") ?? "viewer"),
    });
    if (rpcError) setError(rpcError.code === "PGRST202" ? "Aplica primero la migración de gestión de equipos y roles en Supabase." : rpcError.message);
    else { form.reset(); setNotice("Rol asignado a la cuenta existente."); await refresh(); }
    setSaving(false);
  }

  if (!canViewMembers) return null;
  return (
    <details className="panel members-panel">
      <summary><span><small>ORGANIZACIÓN</small><strong>Miembros y roles</strong></span><span className="step-arrow" aria-hidden="true">＋</span></summary>
      <div className="members-content">
        <p className="member-help">La persona debe crear su cuenta primero. Luego puedes asignarle acceso usando el mismo correo.</p>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}
        {loading ? <p className="empty-copy">Cargando miembros…</p> : (
          <ul className="member-list">{members.map((member) => (
            <li key={member.user_id}><span className="member-avatar">{member.email.slice(0, 1).toUpperCase()}</span><span className="member-email">{member.email}</span><span className={`member-role role-${member.role}`}>{roleNames[member.role]}</span></li>
          ))}</ul>
        )}
        {role === "owner" && <form className="member-add-form" onSubmit={(event) => void addMember(event)}>
          <label>Correo de una cuenta ya creada<input type="email" name="email" required placeholder="entrenador@club.com" /></label>
          <div className="form-row"><label>Rol<select name="role" defaultValue="organizer"><option value="organizer">Organizador</option><option value="scorer">Mesa de control</option><option value="viewer">Solo lectura</option></select></label><button className="secondary-button" type="submit" disabled={saving}>{saving ? "Guardando…" : "Asignar acceso"}</button></div>
        </form>}
        <p className="member-footnote">Organizador puede administrar torneos. Mesa de control y solo lectura tienen acceso de lectura mientras se completa la captura de resultados.</p>
        <p className="member-footnote">El propietario administra el espacio. Los roles se aplican solo a esta organización.</p>
      </div>
    </details>
  );
}
