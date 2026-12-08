import { validateMatch, type SetScore } from "./matchValidation.js";
import type { Ruleset, TeamId, TieBreaker } from "./ruleset.js";

export interface StandingTeam {
  id: TeamId;
  name: string;
}

export interface StandingMatch {
  id: string;
  homeTeamId: TeamId;
  awayTeamId: TeamId;
  sets: readonly SetScore[];
  /** Walkovers, retirements, and disqualifications carry a winner; walkovers do not alter set or point ratios. */
  resultType?: "played" | "walkover" | "retired" | "disqualified";
  winnerTeamId?: TeamId;
}

export interface TeamStanding {
  teamId: TeamId;
  teamName: string;
  position: number;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  setsWon: number;
  setsLost: number;
  pointsWon: number;
  pointsLost: number;
  matchPoints: number;
  /** Criterion that broke the tie, or null when the position is shared. */
  decidedBy: TieBreaker | null;
}

interface Totals {
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  setsWon: number;
  setsLost: number;
  pointsWon: number;
  pointsLost: number;
  matchPoints: number;
}

const emptyTotals = (): Totals => ({
  matchesPlayed: 0,
  matchesWon: 0,
  matchesLost: 0,
  setsWon: 0,
  setsLost: 0,
  pointsWon: 0,
  pointsLost: 0,
  matchPoints: 0,
});

function awardMatchPoints(setsWon: number, setsLost: number, rules: Ruleset): { winner: number; loser: number } {
  const decidedByFinalSet = rules.bestOf > 1 && setsWon + setsLost === rules.bestOf;
  if (decidedByFinalSet) {
    return { winner: rules.matchPoints.winByDecider, loser: rules.matchPoints.lossByDecider };
  }
  return { winner: rules.matchPoints.winWithoutDecider, loser: rules.matchPoints.lossStraight };
}

function ratio(numerator: number, denominator: number): number {
  if (denominator !== 0) return numerator / denominator;
  return Number.POSITIVE_INFINITY;
}

function tieValue(standing: Totals, criterion: TieBreaker): number {
  switch (criterion) {
    case "match_points": return standing.matchPoints;
    case "matches_won": return standing.matchesWon;
    case "set_ratio": return ratio(standing.setsWon, standing.setsLost);
    case "point_ratio": return ratio(standing.pointsWon, standing.pointsLost);
    case "set_diff": return standing.setsWon - standing.setsLost;
    case "point_diff": return standing.pointsWon - standing.pointsLost;
    case "head_to_head":
    case "draw": return 0;
  }
}

function addMatch(
  totals: Map<TeamId, Totals>,
  match: StandingMatch,
  winnerId: TeamId,
  rules: Ruleset,
  countRatios: boolean,
): void {
  const home = totals.get(match.homeTeamId)!;
  const away = totals.get(match.awayTeamId)!;
  const homeWon = winnerId === match.homeTeamId;
  const winner = homeWon ? home : away;
  const loser = homeWon ? away : home;
  winner.matchesPlayed += 1;
  winner.matchesWon += 1;
  loser.matchesPlayed += 1;
  loser.matchesLost += 1;

  if (match.resultType === "walkover" || ((match.resultType === "retired" || match.resultType === "disqualified") && match.sets.length === 0)) {
    winner.matchPoints += rules.matchPoints.walkoverWin;
    loser.matchPoints += rules.matchPoints.walkoverLoss;
    return;
  }

  let homeSets = 0;
  let awaySets = 0;
  for (const set of match.sets) {
    if (set.home > set.away) homeSets += 1;
    else awaySets += 1;
    if (countRatios) {
      home.pointsWon += set.home;
      home.pointsLost += set.away;
      away.pointsWon += set.away;
      away.pointsLost += set.home;
    }
  }
  if (countRatios) {
    home.setsWon += homeSets;
    home.setsLost += awaySets;
    away.setsWon += awaySets;
    away.setsLost += homeSets;
  }

  if (match.resultType === "retired" || match.resultType === "disqualified") {
    winner.matchPoints += rules.matchPoints.walkoverWin;
    loser.matchPoints += rules.matchPoints.walkoverLoss;
    return;
  }

  const points = awardMatchPoints(homeSets, awaySets, rules);
  winner.matchPoints += points.winner;
  loser.matchPoints += points.loser;
}

function validateInput(teams: readonly StandingTeam[], matches: readonly StandingMatch[], rules: Ruleset): void {
  const ids = new Set<TeamId>();
  for (const team of teams) {
    if (!team.id || !team.name.trim()) throw new Error("Cada equipo debe tener un ID y un nombre.");
    if (ids.has(team.id)) throw new Error(`El ID de equipo '${team.id}' está repetido.`);
    ids.add(team.id);
  }
  const matchIds = new Set<string>();
  for (const match of matches) {
    if (matchIds.has(match.id)) throw new Error(`El partido '${match.id}' está repetido.`);
    matchIds.add(match.id);
    if (match.homeTeamId === match.awayTeamId) throw new Error(`El partido '${match.id}' enfrenta al equipo consigo mismo.`);
    if (!ids.has(match.homeTeamId) || !ids.has(match.awayTeamId)) throw new Error(`El partido '${match.id}' contiene un equipo desconocido.`);
    const resultType = match.resultType ?? "played";
    if (resultType === "walkover" || resultType === "retired" || resultType === "disqualified") {
      if (match.winnerTeamId !== match.homeTeamId && match.winnerTeamId !== match.awayTeamId) {
        throw new Error(`El resultado '${match.id}' debe indicar un ganador participante.`);
      }
    } else {
      const result = validateMatch(match.sets, rules);
      if (!result.valid) throw new Error(`Resultado inválido en '${match.id}': ${result.reason}`);
      const winner = result.winner === "home" ? match.homeTeamId : match.awayTeamId;
      if (match.winnerTeamId && match.winnerTeamId !== winner) throw new Error(`El ganador indicado en '${match.id}' no coincide con sus sets.`);
    }
  }
}

function resolveMatchWinnerId(match: StandingMatch, rules: Ruleset): TeamId {
  const resultType = match.resultType ?? "played";
  if (resultType === "walkover" || resultType === "retired" || resultType === "disqualified") {
    return match.winnerTeamId!;
  }
  const result = validateMatch(match.sets, rules) as { valid: true; winner: "home" | "away" };
  return result.winner === "home" ? match.homeTeamId : match.awayTeamId;
}

function activeMatchesForStandings(matches: readonly StandingMatch[], rules: Ruleset): StandingMatch[] {
  if (rules.disqualificationPolicy !== "void_all") return [...matches];
  const disqualifiedTeams = new Set<TeamId>();
  for (const match of matches) {
    if (match.resultType === "disqualified" && match.winnerTeamId) {
      const loser = match.winnerTeamId === match.homeTeamId ? match.awayTeamId : match.homeTeamId;
      disqualifiedTeams.add(loser);
    }
  }
  if (disqualifiedTeams.size === 0) return [...matches];
  return matches.filter((match) => !disqualifiedTeams.has(match.homeTeamId) && !disqualifiedTeams.has(match.awayTeamId));
}

function buildMiniTotals(teamIds: readonly TeamId[], matches: readonly StandingMatch[], rules: Ruleset): Map<TeamId, Totals> {
  const included = new Set(teamIds);
  const mini = new Map<TeamId, Totals>(teamIds.map((id) => [id, emptyTotals()] as const));
  for (const match of matches) {
    if (!included.has(match.homeTeamId) || !included.has(match.awayTeamId)) continue;
    const winnerId = resolveMatchWinnerId(match, rules);
    addMatch(mini, match, winnerId, rules, true);
  }
  return mini;
}

interface RankedTeam { id: TeamId; decidedBy: TieBreaker | null }

function rankBlock(
  ids: readonly TeamId[],
  criteria: readonly TieBreaker[],
  criterionIndex: number,
  totals: Map<TeamId, Totals>,
  allMatches: readonly StandingMatch[],
  rules: Ruleset,
): RankedTeam[][] {
  if (ids.length <= 1 || criterionIndex >= criteria.length) return [ids.map((id) => ({ id, decidedBy: null }))];
  const criterion = criteria[criterionIndex];
  const values = criterion === "head_to_head" ? buildMiniTotals(ids, allMatches, rules) : totals;
  const groups = new Map<number, TeamId[]>();
  for (const id of ids) {
    const value = tieValue(values.get(id)!, criterion);
    const group = groups.get(value) ?? [];
    group.push(id);
    groups.set(value, group);
  }

  const orderedValues = [...groups.keys()].sort((a, b) => b - a);
  const ranked: RankedTeam[][] = [];
  for (const value of orderedValues) {
    const block = groups.get(value)!;
    if (block.length === 1) {
      ranked.push([{ id: block[0], decidedBy: criterion }]);
      continue;
    }

    if (criterion === "head_to_head") {
      // Rank the mini-table using the configured numeric criteria, then keep
      // unresolved teams together for the remaining tournament criteria.
      const miniCriteria = criteria.filter((item) => item !== "head_to_head" && item !== "draw");
      const miniRanks = rankBlock(block, miniCriteria, 0, values, allMatches, rules);
      for (const miniRank of miniRanks) {
        if (miniRank.length === 1) ranked.push([{ id: miniRank[0].id, decidedBy: criterion }]);
        else ranked.push(...rankBlock(miniRank.map((item) => item.id), criteria, criterionIndex + 1, totals, allMatches, rules));
      }
      continue;
    }

    ranked.push(...rankBlock(block, criteria, criterionIndex + 1, totals, allMatches, rules));
  }
  return ranked;
}

/** Recalculates standings from completed results; no table state is persisted. */
export function calculateStandings(
  teams: readonly StandingTeam[],
  matches: readonly StandingMatch[],
  rules: Ruleset,
): TeamStanding[] {
  validateInput(teams, matches, rules);
  const effectiveMatches = activeMatchesForStandings(matches, rules);
  const totals = new Map<TeamId, Totals>(teams.map((team) => [team.id, emptyTotals()] as const));
  for (const match of effectiveMatches) {
    const winnerId = resolveMatchWinnerId(match, rules);
    addMatch(totals, match, winnerId, rules, true);
  }

  const inputOrder = new Map<TeamId, number>(teams.map((team, index) => [team.id, index] as const));
  const ranks = rankBlock(teams.map((team) => team.id), rules.tiebreakers, 0, totals, effectiveMatches, rules)
    .map((block) => block.sort((a, b) => inputOrder.get(a.id)! - inputOrder.get(b.id)!));

  const standings: TeamStanding[] = [];
  let position = 1;
  for (const block of ranks) {
    for (const item of block) {
      const team = teams.find((candidate) => candidate.id === item.id)!;
      standings.push({ teamId: team.id, teamName: team.name, position, ...totals.get(team.id)!, decidedBy: block.length > 1 ? null : item.decidedBy });
    }
    position += block.length;
  }
  return standings;
}

export interface CrossGroupInput {
  groupId: string;
  groupName: string;
  teams: readonly StandingTeam[];
  matches: readonly StandingMatch[];
}

export interface CrossGroupStanding extends TeamStanding {
  groupId: string;
  groupName: string;
  groupPosition: number;
}

/**
 * Compares teams across multiple groups for a given group position (e.g. best 3rd-place finishers).
 * When groups differ in size, matches against the bottom-ranked teams of larger groups are excluded.
 */
export function compareCrossGroupStandings(
  groups: readonly CrossGroupInput[],
  targetGroupPosition: number,
  rules: Ruleset,
): CrossGroupStanding[] {
  if (groups.length === 0) return [];
  const minGroupSize = Math.min(...groups.map((group) => group.teams.length));
  const candidates: Array<{ team: StandingTeam; groupId: string; groupName: string; groupPosition: number; totals: Totals }> = [];

  for (const group of groups) {
    const fullTable = calculateStandings(group.teams, group.matches, rules);
    const targetRow = fullTable.find((row) => row.position === targetGroupPosition);
    if (!targetRow) continue;

    const excess = Math.max(0, group.teams.length - minGroupSize);
    const excludedIds = new Set(fullTable.slice(fullTable.length - excess).map((row) => row.teamId));
    const trimmedTeams = group.teams.filter((team) => !excludedIds.has(team.id));
    const trimmedMatches = activeMatchesForStandings(
      group.matches.filter((match) => !excludedIds.has(match.homeTeamId) && !excludedIds.has(match.awayTeamId)),
      rules,
    );

    const totalsMap = new Map<TeamId, Totals>(trimmedTeams.map((team) => [team.id, emptyTotals()] as const));
    for (const match of trimmedMatches) {
      addMatch(totalsMap, match, resolveMatchWinnerId(match, rules), rules, true);
    }

    const team = group.teams.find((item) => item.id === targetRow.teamId)!;
    const normalizedTotals = totalsMap.get(targetRow.teamId) ?? {
      matchesPlayed: targetRow.matchesPlayed,
      matchesWon: targetRow.matchesWon,
      matchesLost: targetRow.matchesLost,
      setsWon: targetRow.setsWon,
      setsLost: targetRow.setsLost,
      pointsWon: targetRow.pointsWon,
      pointsLost: targetRow.pointsLost,
      matchPoints: targetRow.matchPoints,
    };
    candidates.push({
      team,
      groupId: group.groupId,
      groupName: group.groupName,
      groupPosition: targetRow.position,
      totals: normalizedTotals,
    });
  }

  if (candidates.length === 0) return [];
  const totalsById = new Map<TeamId, Totals>(candidates.map((item) => [item.team.id, item.totals] as const));
  const crossCriteria = rules.tiebreakers.filter((criterion) => criterion !== "head_to_head");
  const ranks = rankBlock(candidates.map((item) => item.team.id), crossCriteria, 0, totalsById, [], rules);

  const result: CrossGroupStanding[] = [];
  let position = 1;
  for (const block of ranks) {
    for (const item of block) {
      const candidate = candidates.find((entry) => entry.team.id === item.id)!;
      result.push({
        teamId: candidate.team.id,
        teamName: candidate.team.name,
        groupId: candidate.groupId,
        groupName: candidate.groupName,
        groupPosition: candidate.groupPosition,
        position,
        ...candidate.totals,
        decidedBy: block.length > 1 ? null : item.decidedBy,
      });
    }
    position += block.length;
  }
  return result;
}
