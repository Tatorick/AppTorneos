import { CLASSIFICATORY_BEST_OF_THREE, type Ruleset } from "@torneos/engine";

export interface TournamentRecord {
  id: string;
  org_id?: string;
  name: string;
  slug?: string;
  category: string;
  gender: string;
  venue?: string | null;
  city: string | null;
  start_date: string | null;
  end_date?: string | null;
  status: string;
  default_ruleset_id?: string | null;
  birth_year_min?: number | null;
  birth_year_max?: number | null;
  age_cutoff_date?: string | null;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
  max_teams?: number | null;
  registration_fee?: number | null;
  payment_instructions?: string | null;
  allow_online_registration?: boolean;
  theme?: Record<string, unknown>;
  locale?: string;
  settings: Record<string, unknown>;
}

export interface RulesetRecord {
  id: string;
  org_id: string;
  name: string;
  config: Ruleset;
  is_template: boolean;
}

export interface CourtRecord {
  id: string;
  tournament_id: string;
  name: string;
  venue_name?: string | null;
  position: number;
  active: boolean;
}

export interface PhaseRecord {
  id: string;
  tournament_id: string;
  parent_phase_id?: string | null;
  name: string;
  kind: "round_robin" | "groups" | "single_elim";
  position: number;
  ruleset_id: string | null;
  config: Record<string, unknown>;
  status: "pending" | "active" | "done";
}

export interface TournamentGroupRecord {
  id: string;
  phase_id: string;
  tournament_id: string;
  name: string;
  position: number;
}

export interface GroupTeamRecord {
  group_id: string;
  registration_id: string;
  tournament_id: string;
  slot: number | null;
}

export interface MatchSetRecord {
  match_id: string;
  set_number: number;
  home_points: number;
  away_points: number;
}

export interface MatchRecord {
  id: string;
  tournament_id: string;
  phase_id: string | null;
  group_id: string | null;
  match_number: number;
  round_label: string | null;
  home_slot: Record<string, unknown>;
  away_slot: Record<string, unknown>;
  home_registration_id: string | null;
  away_registration_id: string | null;
  court_id: string | null;
  scheduled_at: string | null;
  ruleset_id: string | null;
  status: "scheduled" | "live" | "finished" | "walkover" | "cancelled";
  result_type: "normal" | "walkover" | "retired" | "disqualified";
  winner_registration_id: string | null;
  duration_min?: number | null;
  locked: boolean;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  sets?: MatchSetRecord[];
}

export interface ScheduleBlockRecord {
  id: string;
  tournament_id: string;
  court_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string;
}

export interface AdvancementRuleRecord {
  id: string;
  tournament_id: string;
  from_phase_id: string;
  from_group_id: string | null;
  from_position: number;
  to_phase_id: string;
  best_n: number | null;
  to_seed: number | null;
}

export function resolveRulesetConfig(
  rulesetId: string | null | undefined,
  rulesets: readonly RulesetRecord[],
  fallbackId?: string | null,
): Ruleset {
  const match = rulesets.find((r) => r.id === rulesetId) ?? rulesets.find((r) => r.id === fallbackId);
  return match?.config ?? CLASSIFICATORY_BEST_OF_THREE;
}
