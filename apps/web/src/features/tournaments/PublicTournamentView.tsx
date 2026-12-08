import { useCallback, useEffect, useMemo, useState } from "react";
import { CLASSIFICATORY_BEST_OF_THREE, calculateStandings, type Ruleset, type StandingMatch } from "@torneos/engine";
import { t } from "../../i18n";
import { isSupabaseConfigured, supabase } from "../../lib/supabase";
import { getTournamentThemeVars, type TournamentTheme } from "../../lib/theme";

interface PublicPayload {
  tournament: {
    id: string;
    name: string;
    slug: string;
    category: string;
    gender: string;
    venue: string | null;
    city: string | null;
    start_date: string | null;
    end_date: string | null;
    status: string;
    theme: TournamentTheme | null;
    settings: { publicHideMinorNames?: boolean };
  };
  courts: Array<{ id: string; name: string; venue_name: string | null; position: number }>;
  phases: Array<{ id: string; name: string; kind: string; position: number; status: string; ruleset_id: string | null }>;
  rulesets: Array<{ id: string; name: string; config: Ruleset }>;
  groups: Array<{ id: string; phase_id: string; name: string; position: number }>;
  group_teams: Array<{ group_id: string; registration_id: string; slot: number | null }>;
  teams: Array<{ registration_id: string; team_id: string; name: string; club: string | null; city: string | null; seed: number | null }>;
  matches: Array<{
    id: string;
    phase_id: string;
    group_id: string | null;
    match_number: number;
    round_label: string | null;
    home_registration_id: string | null;
    away_registration_id: string | null;
    court_id: string | null;
    scheduled_at: string | null;
    ruleset_id: string | null;
    status: string;
    result_type: string;
    winner_registration_id: string | null;
    sets: Array<{ set_number: number; home_points: number; away_points: number }>;
  }>;
  awards: Array<{ award: string; note: string | null; player_name: string; jersey_number: number | null; team_name: string }>;
}

type ViewTab = "live" | "schedule" | "standings" | "my_team" | "awards";

function maskName(fullName: string, hideFull: boolean): string {
  if (!hideFull) return fullName;
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part[0].toUpperCase()}.`)
    .join(" ");
}

export default function PublicTournamentView({ slug, initialTv = false }: { slug: string; initialTv?: boolean }) {
  const [data, setData] = useState<PublicPayload | null>(null);
  const [tab, setTab] = useState<ViewTab>("live");
  const [tvMode, setTvMode] = useState(initialTv);
  const [tvSlide, setTvSlide] = useState(0);
  const [selectedCourt, setSelectedCourt] = useState("all");
  const [teamQuery, setTeamQuery] = useState("");
  const [selectedTeamRegId, setSelectedTeamRegId] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) { setLoading(false); return; }
    const { data: rpcData } = await supabase.rpc("get_public_tournament", { p_slug: slug });
    if (rpcData) setData(rpcData as PublicPayload);
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  // Realtime live updates for matches & sets
  useEffect(() => {
    if (!supabase || !data?.tournament.id) return;
    const channel = supabase
      .channel(`public-tournament-${data.tournament.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${data.tournament.id}` }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "match_sets", filter: `tournament_id=eq.${data.tournament.id}` }, () => void load())
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [data?.tournament.id, load]);

  // Auto-rotate slides in TV mode every 10 seconds
  useEffect(() => {
    if (!tvMode) return;
    const timer = setInterval(() => setTvSlide((prev) => (prev + 1) % 3), 10_000);
    return () => clearInterval(timer);
  }, [tvMode]);

  const teamNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const tm of data?.teams ?? []) map.set(tm.registration_id, tm.name);
    return map;
  }, [data?.teams]);

  const tables = useMemo(() => {
    if (!data) return [];
    const out: Array<{ title: string; rows: ReturnType<typeof calculateStandings> }> = [];
    for (const phase of data.phases) {
      if (phase.kind !== "groups") continue;
      const rules = data.rulesets.find((r) => r.id === phase.ruleset_id)?.config ?? CLASSIFICATORY_BEST_OF_THREE;
      for (const grp of data.groups.filter((g) => g.phase_id === phase.id)) {
        const members = data.group_teams
          .filter((gt) => gt.group_id === grp.id)
          .map((gt) => ({ id: gt.registration_id, name: teamNames.get(gt.registration_id) ?? "Equipo" }));
        if (!members.length) continue;
        const grpMatches: StandingMatch[] = data.matches
          .filter((m) => m.group_id === grp.id && (m.status === "finished" || m.status === "walkover") && m.home_registration_id && m.away_registration_id)
          .map((m) => ({
            id: m.id,
            homeTeamId: m.home_registration_id!,
            awayTeamId: m.away_registration_id!,
            resultType: m.result_type === "normal" ? "played" : (m.result_type as StandingMatch["resultType"]),
            winnerTeamId: m.winner_registration_id ?? undefined,
            sets: m.sets.map((s) => ({ home: s.home_points, away: s.away_points })),
          }));
        try {
          out.push({ title: `Grupo ${grp.name}`, rows: calculateStandings(members, grpMatches, rules) });
        } catch {
          // ignore
        }
      }
    }
    return out;
  }, [data, teamNames]);

  if (loading) return <main className="auth-shell"><div className="loading-card">Cargando torneo en vivo…</div></main>;

  if (!data) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">TORNEO NO PUBLICADO</p>
          <h1>Vista pública no disponible.</h1>
          <p className="section-description">El torneo aún está en borrador o el enlace no existe.</p>
        </section>
      </main>
    );
  }

  const hideNames = Boolean(data.tournament.settings?.publicHideMinorNames);
  const themeVars = getTournamentThemeVars(data.tournament.theme);
  const liveAndRecent = data.matches.filter((m) => m.status === "live" || m.status === "finished" || m.status === "walkover").slice(-10).reverse();
  const upcoming = data.matches.filter((m) => m.status === "scheduled").slice(0, 12);
  const filteredTeams = data.teams.filter((tm) => tm.name.toLowerCase().includes(teamQuery.toLowerCase()));
  const myTeamMatches = selectedTeamRegId
    ? data.matches.filter((m) => m.home_registration_id === selectedTeamRegId || m.away_registration_id === selectedTeamRegId)
    : [];

  return (
    <main className={`workspace-shell${tvMode ? " tv-mode-shell" : ""}`} style={themeVars as React.CSSProperties}>
      <header className="topbar">
        <a className="wordmark" href="?"><span className="brand-mark">C</span><span>cancha<span className="wordmark-period">.</span></span></a>
        <div className="inline-actions">
          <span className="topbar-note">EN VIVO</span>
          <button className="secondary-button" type="button" onClick={() => setTvMode((v) => !v)}>
            {tvMode ? "Salir modo TV" : "Modo TV 📺"}
          </button>
        </div>
      </header>

      <section className="public-hero-banner">
        <div>
          <p className="eyebrow">{data.tournament.category} · {data.tournament.city || data.tournament.venue || "Torneo oficial"}</p>
          <h1>{data.tournament.theme?.displayName || data.tournament.name}</h1>
          {data.tournament.theme?.welcomeText && <p>{data.tournament.theme.welcomeText}</p>}
        </div>
        {data.tournament.theme?.logoUrl && <img className="public-logo" src={data.tournament.theme.logoUrl} alt="Logo del torneo" />}
      </section>

      {tvMode ? (
        <section className="tv-stage">
          {tvSlide === 0 && (
            <div className="panel team-management">
              <h2>Marcadores en vivo y recientes</h2>
              <div className="public-match-grid">
                {liveAndRecent.map((m) => (
                  <article key={m.id} className="bracket-card">
                    <header><span>#{m.match_number} · {data.courts.find((c) => c.id === m.court_id)?.name ?? "-"}</span><span className="status-pill">{m.status}</span></header>
                    <div className="bracket-team"><span>{teamNames.get(m.home_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.home_points).join(" · ")}</strong></div>
                    <div className="bracket-team"><span>{teamNames.get(m.away_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.away_points).join(" · ")}</strong></div>
                  </article>
                ))}
              </div>
            </div>
          )}
          {tvSlide === 1 && (
            <div className="panel team-management">
              <h2>Tablas de posiciones</h2>
              <div className="draw-groups">
                {tables.map((tbl) => (
                  <article key={tbl.title} className="draw-group">
                    <header><h3>{tbl.title}</h3></header>
                    <div className="draw-team-list">
                      {tbl.rows.map((r) => (
                        <div key={r.teamId} className="draw-team"><strong>{r.position}. {r.teamName}</strong><span>{r.matchPoints} pts ({r.setsWon}-{r.setsLost})</span></div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
          {tvSlide === 2 && (
            <div className="panel team-management">
              <h2>Próximos partidos</h2>
              <div className="public-match-grid">
                {upcoming.map((m) => (
                  <article key={m.id} className="bracket-card">
                    <header><span>#{m.match_number} · {data.courts.find((c) => c.id === m.court_id)?.name ?? "Cancha"}</span><span>{m.scheduled_at ? new Date(m.scheduled_at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }) : "Pronto"}</span></header>
                    <div className="bracket-team"><span>{teamNames.get(m.home_registration_id ?? "") ?? "Por definir"}</span></div>
                    <div className="bracket-team"><span>{teamNames.get(m.away_registration_id ?? "") ?? "Por definir"}</span></div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          <nav className="tournament-tabs">
            <button className={tab === "live" ? "active" : ""} onClick={() => setTab("live")}>En vivo</button>
            <button className={tab === "schedule" ? "active" : ""} onClick={() => setTab("schedule")}>Calendario</button>
            <button className={tab === "standings" ? "active" : ""} onClick={() => setTab("standings")}>Tablas y llaves</button>
            <button className={tab === "my_team" ? "active" : ""} onClick={() => setTab("my_team")}>Mi equipo</button>
            <button className={tab === "awards" ? "active" : ""} onClick={() => setTab("awards")}>Premios</button>
          </nav>

          {tab === "live" && (
            <section className="panel team-management">
              <h2>Resultados y próximos partidos</h2>
              <div className="public-match-grid">
                {[...liveAndRecent, ...upcoming].map((m) => (
                  <article key={m.id} className="bracket-card">
                    <header>
                      <span>#{m.match_number} · {data.courts.find((c) => c.id === m.court_id)?.name ?? "Cancha"}</span>
                      <span className="status-pill">{m.scheduled_at ? new Date(m.scheduled_at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }) : m.status}</span>
                    </header>
                    <div className={`bracket-team${m.winner_registration_id === m.home_registration_id && m.winner_registration_id ? " is-winner" : ""}`}>
                      <span>{teamNames.get(m.home_registration_id ?? "") ?? "Por definir"}</span>
                      <strong>{m.sets.map((s) => s.home_points).join(" · ")}</strong>
                    </div>
                    <div className={`bracket-team${m.winner_registration_id === m.away_registration_id && m.winner_registration_id ? " is-winner" : ""}`}>
                      <span>{teamNames.get(m.away_registration_id ?? "") ?? "Por definir"}</span>
                      <strong>{m.sets.map((s) => s.away_points).join(" · ")}</strong>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {tab === "schedule" && (
            <section className="panel team-management">
              <div className="panel-heading">
                <h2>Calendario completo</h2>
                <select value={selectedCourt} onChange={(e) => setSelectedCourt(e.target.value)}>
                  <option value="all">Todas las canchas</option>
                  {data.courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="public-match-grid">
                {data.matches
                  .filter((m) => selectedCourt === "all" || m.court_id === selectedCourt)
                  .map((m) => (
                    <article key={m.id} className="bracket-card">
                      <header>
                        <span>#{m.match_number} · {data.courts.find((c) => c.id === m.court_id)?.name ?? "Sin cancha"}</span>
                        <span>{m.scheduled_at ? new Date(m.scheduled_at).toLocaleString("es") : "Por definir"}</span>
                      </header>
                      <div className="bracket-team"><span>{teamNames.get(m.home_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.home_points).join(" · ")}</strong></div>
                      <div className="bracket-team"><span>{teamNames.get(m.away_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.away_points).join(" · ")}</strong></div>
                    </article>
                  ))}
              </div>
            </section>
          )}

          {tab === "standings" && (
            <section className="panel team-management">
              <h2>Tablas de posiciones</h2>
              {tables.map((tbl) => (
                <div key={tbl.title} className="standings-table-block">
                  <h3>{tbl.title}</h3>
                  <div className="table-scroll">
                    <table className="standings-table">
                      <thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>PG</th><th>Pts</th><th>Sets</th><th>Desempate</th></tr></thead>
                      <tbody>
                        {tbl.rows.map((r) => (
                          <tr key={r.teamId}>
                            <td><strong>{r.position}</strong></td><td>{r.teamName}</td><td>{r.matchesPlayed}</td><td>{r.matchesWon}</td>
                            <td><strong>{r.matchPoints}</strong></td><td>{r.setsWon}-{r.setsLost}</td>
                            <td><small>{r.decidedBy ? t(`tiebreakers.${r.decidedBy}`, r.decidedBy) : "-"}</small></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </section>
          )}

          {tab === "my_team" && (
            <section className="panel team-management">
              <h2>¿Cuándo y dónde juega mi equipo?</h2>
              <div className="form-row" style={{ marginBottom: 14 }}>
                <input placeholder="Buscar equipo por nombre…" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)} />
                <select value={selectedTeamRegId} onChange={(e) => setSelectedTeamRegId(e.target.value)}>
                  <option value="">Selecciona un equipo</option>
                  {filteredTeams.map((tm) => <option key={tm.registration_id} value={tm.registration_id}>{tm.name}</option>)}
                </select>
              </div>
              <div className="public-match-grid">
                {myTeamMatches.map((m) => (
                  <article key={m.id} className="bracket-card">
                    <header>
                      <span>#{m.match_number} · {data.courts.find((c) => c.id === m.court_id)?.name ?? "Cancha"}</span>
                      <span>{m.scheduled_at ? new Date(m.scheduled_at).toLocaleString("es") : "Por definir"}</span>
                    </header>
                    <div className="bracket-team"><span>{teamNames.get(m.home_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.home_points).join(" · ")}</strong></div>
                    <div className="bracket-team"><span>{teamNames.get(m.away_registration_id ?? "") ?? "Por definir"}</span><strong>{m.sets.map((s) => s.away_points).join(" · ")}</strong></div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {tab === "awards" && (
            <section className="panel team-management">
              <h2>Premios y Equipo Ideal</h2>
              {data.awards.length === 0 ? <p className="empty-copy">Los premios se publicarán al finalizar el torneo.</p> : (
                <ul className="roster-list">
                  {data.awards.map((a, idx) => (
                    <li key={idx}>
                      <span className="status-pill">{a.award}</span>
                      <span className="player-name"><strong>{maskName(a.player_name, hideNames)}</strong> ({a.team_name})</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
