export type AwardPosition = "setter" | "outside" | "opposite" | "middle" | "libero" | "mvp";

export interface MatchAwardRecord {
  matchId: string;
  position: AwardPosition;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
}

export interface PlayerAwardRankingRow {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  position: AwardPosition;
  awardsCount: number;
}

export interface IdealTeamSelection {
  setter: PlayerAwardRankingRow | null;
  outsides: PlayerAwardRankingRow[];
  middles: PlayerAwardRankingRow[];
  opposite: PlayerAwardRankingRow | null;
  libero: PlayerAwardRankingRow | null;
  mvp: PlayerAwardRankingRow | null;
}

export function rankMatchAwards(records: readonly MatchAwardRecord[]): Map<AwardPosition, PlayerAwardRankingRow[]> {
  const byPosition = new Map<AwardPosition, Map<string, PlayerAwardRankingRow>>();
  const positions: AwardPosition[] = ["setter", "outside", "opposite", "middle", "libero", "mvp"];
  for (const pos of positions) byPosition.set(pos, new Map());

  for (const record of records) {
    const bucket = byPosition.get(record.position)!;
    const existing = bucket.get(record.playerId);
    if (existing) {
      existing.awardsCount += 1;
    } else {
      bucket.set(record.playerId, {
        playerId: record.playerId,
        playerName: record.playerName,
        teamId: record.teamId,
        teamName: record.teamName,
        position: record.position,
        awardsCount: 1,
      });
    }
  }

  const ranked = new Map<AwardPosition, PlayerAwardRankingRow[]>();
  for (const pos of positions) {
    const rows = [...byPosition.get(pos)!.values()].sort(
      (a, b) => b.awardsCount - a.awardsCount || a.playerName.localeCompare(b.playerName),
    );
    ranked.set(pos, rows);
  }
  return ranked;
}

/** Proposes an FIVB-style Ideal Team: 1 setter, 2 outsides, 2 middles, 1 opposite, 1 libero + MVP. */
export function proposeIdealTeam(records: readonly MatchAwardRecord[]): IdealTeamSelection {
  const ranked = rankMatchAwards(records);
  return {
    setter: ranked.get("setter")?.[0] ?? null,
    outsides: (ranked.get("outside") ?? []).slice(0, 2),
    middles: (ranked.get("middle") ?? []).slice(0, 2),
    opposite: ranked.get("opposite")?.[0] ?? null,
    libero: ranked.get("libero")?.[0] ?? null,
    mvp: ranked.get("mvp")?.[0] ?? null,
  };
}
