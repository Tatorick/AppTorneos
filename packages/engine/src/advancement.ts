import {
  calculateStandings,
  compareCrossGroupStandings,
  type CrossGroupInput,
  type StandingMatch,
  type StandingTeam,
  type TeamStanding,
} from "./standings.js";
import type { Ruleset, TeamId } from "./ruleset.js";

export interface AdvancementRule {
  id: string;
  fromPhaseId: string;
  /** null = applies across all groups in the source phase (either every Nth or best N of position). */
  fromGroupId: string | null;
  fromPosition: number;
  toPhaseId: string;
  /** Optional limit when selecting the best N teams across groups at `fromPosition`. */
  bestN?: number | null;
  toSeed?: number | null;
}

export interface AdvancementAssignment {
  ruleId: string;
  teamId: TeamId;
  teamName: string;
  sourceGroupId: string;
  sourceGroupName: string;
  sourcePosition: number;
  toPhaseId: string;
  toSeed: number;
  decidedBy: string | null;
}

export interface AdvancementTieWarning {
  ruleId: string;
  scope: string;
  teamIds: TeamId[];
  message: string;
}

export interface AdvancementResolution {
  assignments: AdvancementAssignment[];
  unresolvedTies: AdvancementTieWarning[];
  groupStandings: Map<string, TeamStanding[]>;
}

export type PhaseSymbolicSlot =
  | { type: "team"; teamId: string }
  | { type: "group_position"; groupId: string; position: number }
  | { type: "winner_of"; matchId: string }
  | { type: "loser_of"; matchId: string }
  | { type: "bye" };

export function computePhaseAdvancement(
  groups: readonly CrossGroupInput[],
  rules: readonly AdvancementRule[],
  ruleset: Ruleset,
): AdvancementResolution {
  const groupStandings = new Map<string, TeamStanding[]>();
  for (const group of groups) {
    groupStandings.set(group.groupId, calculateStandings(group.teams, group.matches, ruleset));
  }

  const assignments: AdvancementAssignment[] = [];
  const unresolvedTies: AdvancementTieWarning[] = [];
  const nextSeedByPhase = new Map<string, number>();

  const claimSeed = (toPhaseId: string, requested?: number | null): number => {
    if (requested && requested > 0) return requested;
    const current = nextSeedByPhase.get(toPhaseId) ?? 1;
    nextSeedByPhase.set(toPhaseId, current + 1);
    return current;
  };

  for (const rule of rules) {
    if (rule.fromGroupId) {
      const group = groups.find((item) => item.groupId === rule.fromGroupId);
      const table = groupStandings.get(rule.fromGroupId) ?? [];
      const matching = table.filter((row) => row.position === rule.fromPosition);
      if (matching.length > 1) {
        unresolvedTies.push({
          ruleId: rule.id,
          scope: group?.groupName ?? rule.fromGroupId,
          teamIds: matching.map((item) => item.teamId),
          message: `Empate sin resolver en ${group?.groupName ?? rule.fromGroupId} para el puesto ${rule.fromPosition}.`,
        });
      }
      if (matching.length >= 1) {
        const chosen = matching[0];
        assignments.push({
          ruleId: rule.id,
          teamId: chosen.teamId,
          teamName: chosen.teamName,
          sourceGroupId: rule.fromGroupId,
          sourceGroupName: group?.groupName ?? rule.fromGroupId,
          sourcePosition: rule.fromPosition,
          toPhaseId: rule.toPhaseId,
          toSeed: claimSeed(rule.toPhaseId, rule.toSeed),
          decidedBy: chosen.decidedBy,
        });
      }
      continue;
    }

    if (rule.bestN && rule.bestN > 0) {
      const crossRanked = compareCrossGroupStandings(groups, rule.fromPosition, ruleset);
      const selected = crossRanked.slice(0, rule.bestN);
      const cutoffRow = selected[selected.length - 1];
      if (cutoffRow) {
        const tiedAtCutoff = crossRanked.filter((row) => row.position === cutoffRow.position);
        if (tiedAtCutoff.length > 1 && crossRanked.indexOf(tiedAtCutoff[tiedAtCutoff.length - 1]) >= rule.bestN) {
          unresolvedTies.push({
            ruleId: rule.id,
            scope: `Mejores ${rule.fromPosition}º`,
            teamIds: tiedAtCutoff.map((item) => item.teamId),
            message: `Empate en el corte de los mejores ${rule.bestN} en puesto ${rule.fromPosition}.`,
          });
        }
      }
      for (const row of selected) {
        assignments.push({
          ruleId: rule.id,
          teamId: row.teamId,
          teamName: row.teamName,
          sourceGroupId: row.groupId,
          sourceGroupName: row.groupName,
          sourcePosition: row.groupPosition,
          toPhaseId: rule.toPhaseId,
          toSeed: claimSeed(rule.toPhaseId, rule.toSeed),
          decidedBy: row.decidedBy,
        });
      }
      continue;
    }

    for (const group of groups) {
      const table = groupStandings.get(group.groupId) ?? [];
      const matching = table.filter((row) => row.position === rule.fromPosition);
      if (matching.length > 1) {
        unresolvedTies.push({
          ruleId: rule.id,
          scope: group.groupName,
          teamIds: matching.map((item) => item.teamId),
          message: `Empate sin resolver en ${group.groupName} para el puesto ${rule.fromPosition}.`,
        });
      }
      if (matching.length >= 1) {
        const chosen = matching[0];
        assignments.push({
          ruleId: rule.id,
          teamId: chosen.teamId,
          teamName: chosen.teamName,
          sourceGroupId: group.groupId,
          sourceGroupName: group.groupName,
          sourcePosition: rule.fromPosition,
          toPhaseId: rule.toPhaseId,
          toSeed: claimSeed(rule.toPhaseId, rule.toSeed),
          decidedBy: chosen.decidedBy,
        });
      }
    }
  }

  return { assignments, unresolvedTies, groupStandings };
}

/** Resolves a general symbolic slot using standings and match results. */
export function resolveSymbolicSlot(
  slot: PhaseSymbolicSlot,
  context: {
    groupStandings?: ReadonlyMap<string, readonly TeamStanding[]>;
    matchResults?: ReadonlyMap<string, { winnerTeamId: string; loserTeamId: string }>;
  },
): string | null {
  switch (slot.type) {
    case "team":
      return slot.teamId;
    case "bye":
      return null;
    case "group_position": {
      const table = context.groupStandings?.get(slot.groupId);
      const row = table?.find((item) => item.position === slot.position);
      return row?.teamId ?? null;
    }
    case "winner_of":
      return context.matchResults?.get(slot.matchId)?.winnerTeamId ?? null;
    case "loser_of":
      return context.matchResults?.get(slot.matchId)?.loserTeamId ?? null;
  }
}

export type { StandingMatch, StandingTeam };
