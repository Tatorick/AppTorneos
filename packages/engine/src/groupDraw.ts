export interface GroupDrawEntrant {
  id: string;
  name: string;
  club?: string | null;
  strength?: number | null;
}

export interface DrawnGroup {
  name: string;
  teams: GroupDrawEntrant[];
  totalStrength: number;
  averageStrength: number;
}

export interface ClubConflict {
  club: string;
  groupName: string;
  teamIds: string[];
}

export interface GroupDrawResult {
  seed: number;
  groups: DrawnGroup[];
  clubConflicts: ClubConflict[];
  equityIndex: number;
}

function groupName(index: number): string {
  let name = "";
  let value = index + 1;
  while (value > 0) {
    value -= 1;
    name = String.fromCharCode(65 + value % 26) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

function makeRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function conflictsFor(groups: readonly DrawnGroup[]): ClubConflict[] {
  const conflicts: ClubConflict[] = [];
  for (const group of groups) {
    const teamsByClub = new Map<string, GroupDrawEntrant[]>();
    for (const team of group.teams) {
      const club = team.club?.trim().toLocaleLowerCase();
      if (!club) continue;
      const bucket = teamsByClub.get(club) ?? [];
      bucket.push(team);
      teamsByClub.set(club, bucket);
    }
    for (const [club, teams] of teamsByClub) {
      if (teams.length > 1) conflicts.push({ club, groupName: group.name, teamIds: teams.map((team) => team.id) });
    }
  }
  return conflicts;
}

function equity(groups: readonly DrawnGroup[]): number {
  const averages = groups.map((group) => group.averageStrength);
  const mean = averages.reduce((sum, value) => sum + value, 0) / averages.length;
  const deviation = Math.sqrt(averages.reduce((sum, value) => sum + (value - mean) ** 2, 0) / averages.length);
  return Math.max(0, Math.round(100 - (deviation / 2) * 100));
}

/** Distributes teams by strength, then tries seeded randomized layouts that keep clubs apart. */
export function balanceTeamsIntoGroups(
  entrants: readonly GroupDrawEntrant[],
  groupCount: number,
  seed: number,
  options: { attempts?: number } = {},
): GroupDrawResult {
  if (!Number.isInteger(groupCount) || groupCount < 2 || groupCount > entrants.length) {
    throw new Error("La cantidad de grupos debe estar entre 2 y el número de equipos.");
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("La semilla debe ser un entero de 32 bits sin signo.");

  const ids = new Set<string>();
  const normalized = entrants.map((entrant) => {
    if (!entrant.id.trim() || !entrant.name.trim()) throw new Error("Cada equipo debe tener ID y nombre.");
    if (ids.has(entrant.id)) throw new Error(`El equipo '${entrant.id}' está repetido.`);
    ids.add(entrant.id);
    const strength = entrant.strength ?? 3;
    if (!Number.isInteger(strength) || strength < 1 || strength > 5) {
      throw new Error(`El nivel de '${entrant.name}' debe ser un entero de 1 a 5.`);
    }
    return { ...entrant, strength };
  });

  const sizes = Array.from({ length: groupCount }, (_, index) =>
    Math.floor(normalized.length / groupCount) + (index < normalized.length % groupCount ? 1 : 0),
  );
  const attempts = Math.max(1, options.attempts ?? 250);
  let best: GroupDrawResult | undefined;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const random = makeRandom((seed + Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const groups: DrawnGroup[] = sizes.map((_, index) => ({ name: groupName(index), teams: [], totalStrength: 0, averageStrength: 0 }));
    const levels = [5, 4, 3, 2, 1];

    for (const level of levels) {
      const bucket = shuffled(normalized.filter((team) => team.strength === level), random);
      for (const team of bucket) {
        const teamClub = team.club?.trim().toLocaleLowerCase() || null;
        const eligible = groups.map((group, index) => ({ group, index }))
          .filter(({ group, index }) => group.teams.length < sizes[index])
          .filter(({ group }) => !teamClub || !group.teams.some((other) => other.club?.trim().toLocaleLowerCase() === teamClub));
        const candidates = eligible.length ? eligible : groups.map((group, index) => ({ group, index })).filter(({ group, index }) => group.teams.length < sizes[index]);
        const bestGroupLevel = Math.min(...candidates.map(({ group }) => group.teams.reduce((count, other) => count + (other.strength === level ? 1 : 0), 0)));
        const levelBalanced = candidates.filter(({ group }) => group.teams.reduce((count, other) => count + (other.strength === level ? 1 : 0), 0) === bestGroupLevel);
        const lowestTotal = Math.min(...levelBalanced.map(({ group }) => group.totalStrength));
        const balanced = levelBalanced.filter(({ group }) => group.totalStrength === lowestTotal);
        const chosen = balanced[Math.floor(random() * balanced.length)];
        chosen.group.teams.push(team);
        chosen.group.totalStrength += level;
      }
    }

    for (const group of groups) group.averageStrength = group.totalStrength / group.teams.length;
    const conflicts = conflictsFor(groups);
    const index = equity(groups);
    const score = conflicts.reduce((sum, conflict) => sum + conflict.teamIds.length - 1, 0) * 1000 + (100 - index);
    if (score < bestScore) {
      bestScore = score;
      best = { seed, groups, clubConflicts: conflicts, equityIndex: index };
    }
    if (conflicts.length === 0 && index === 100) break;
  }

  return best!;
}
