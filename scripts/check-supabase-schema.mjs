import { readFile } from "node:fs/promises";

const envPath = new URL("../apps/web/.env.local", import.meta.url);
let envText;
try {
  envText = await readFile(envPath, "utf8");
} catch {
  console.error("No se encontró apps/web/.env.local.");
  process.exit(1);
}

const env = Object.fromEntries(
  envText.split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map(([, key, rawValue]) => [key, rawValue.replace(/^['"]|['"]$/g, "")]),
);
const baseUrl = env.VITE_SUPABASE_URL;
const anonKey = env.VITE_SUPABASE_ANON_KEY;
if (!baseUrl || !anonKey) {
  console.error("Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en apps/web/.env.local.");
  process.exit(1);
}

const tables = [
  ["organizations", "id,name,slug"],
  ["memberships", "org_id,user_id,role"],
  ["rulesets", "id,org_id,config"],
  ["tournaments", "id,org_id,name,category,gender,status"],
  ["teams", "id,org_id,name"],
  ["registrations", "id,tournament_id,team_id,status"],
  ["registration_players", "id,registration_id,tournament_id,full_name,birth_date"],
  ["phases", "id,tournament_id,kind,position"],
  ["tournament_groups", "id,phase_id,tournament_id,name"],
  ["group_teams", "group_id,registration_id,tournament_id"],
  ["courts", "id,tournament_id,name"],
  ["matches", "id,tournament_id,match_number,status"],
  ["match_sets", "match_id,tournament_id,set_number,home_points,away_points"],
  ["audit_log", "id,org_id,entity,action"],
];

const checks = await Promise.all(tables.map(async ([table, columns]) => {
  try {
    const url = new URL(`/rest/v1/${table}`, baseUrl);
    url.searchParams.set("select", columns);
    url.searchParams.set("limit", "0");
    const response = await fetch(url, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } });
    let code = "";
    try { code = (await response.json()).code ?? ""; } catch { /* Empty response is fine for this schema check. */ }
    return { table, status: response.status, code };
  } catch {
    return { table, status: 0, code: "NETWORK_ERROR" };
  }
}));

for (const check of checks) {
  console.log(`${check.table}: HTTP ${check.status}${check.code ? ` (${check.code})` : ""}`);
}
const failed = checks.filter((check) => check.status !== 200);
if (failed.length) process.exitCode = 1;
