export interface GroupDrawEntrant {
  id: string;
  name: string;
  club?: string | null;
  country?: string | null;
  strength?: number | null;
  seed?: number | null;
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

export interface GroupDrawOptions {
  attempts?: number;
  separateClubs?: boolean;
  separateCountries?: boolean;
}

export interface GroupDrawResult {
  seed: number;
  groups: DrawnGroup[];
  clubConflicts: ClubConflict[];
  countryConflicts?: ClubConflict[];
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

function fieldConflictsFor(groups: readonly DrawnGroup[], selector: (team: GroupDrawEntrant) => string | null | undefined): ClubConflict[] {
  const conflicts: ClubConflict[] = [];
  for (const group of groups) {
    const teamsByValue = new Map<string, GroupDrawEntrant[]>();
    for (const team of group.teams) {
      const value = selector(team)?.trim().toLocaleLowerCase();
      if (!value) continue;
      const bucket = teamsByValue.get(value) ?? [];
      bucket.push(team);
      teamsByValue.set(value, bucket);
    }
    for (const [value, teams] of teamsByValue) {
      if (teams.length > 1) conflicts.push({ club: value, groupName: group.name, teamIds: teams.map((team) => team.id) });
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

/** Distributes teams by strength (and optional top seeds), keeping clubs/countries apart. */
export function balanceTeamsIntoGroups(
  entrants: readonly GroupDrawEntrant[],
  groupCount: number,
  seed: number,
  options: GroupDrawOptions = {},
): GroupDrawResult {
  if (!Number.isInteger(groupCount) || groupCount < 2 || groupCount > entrants.length) {
    throw new Error("La cantidad de grupos debe estar entre 2 y el número de equipos.");
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("La semilla debe ser un entero de 32 bits sin signo.");

  const separateClubs = options.separateClubs ?? true;
  const separateCountries = options.separateCountries ?? false;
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

  // Put larger group sizes first so smaller groups complete earlier and skip the weakest pot.
  const sizes = Array.from({ length: groupCount }, (_, index) =>
    Math.floor(normalized.length / groupCount) + (index < normalized.length % groupCount ? 1 : 0),
  );
  const attempts = Math.max(1, options.attempts ?? 250);
  let best: GroupDrawResult | undefined;
  let bestScore = Number.POSITIVE_INFINITY;

  const seededTeams = normalized
    .filter((team) => team.seed !== undefined && team.seed !== null)
    .sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0));
  const seededIds = new Set(seededTeams.map((team) => team.id));
  const unseededTeams = normalized.filter((team) => !seededIds.has(team.id));

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const random = makeRandom((seed + Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const groups: DrawnGroup[] = sizes.map((_, index) => ({ name: groupName(index), teams: [], totalStrength: 0, averageStrength: 0 }));

    // Place seeded teams across distinct groups first (snake order).
    seededTeams.forEach((team, idx) => {
      const cycle = Math.floor(idx / groupCount);
      const offset = idx % groupCount;
      const targetIndex = cycle % 2 === 0 ? offset : groupCount - 1 - offset;
      const group = groups[targetIndex];
      if (group.teams.length < sizes[targetIndex]) {
        group.teams.push(team);
        group.totalStrength += team.strength;
      }
    });

    const levels = [5, 4, 3, 2, 1];
    for (const level of levels) {
      const bucket = shuffled(unseededTeams.filter((team) => team.strength === level), random);
      for (const team of bucket) {
        const teamClub = separateClubs ? team.club?.trim().toLocaleLowerCase() || null : null;
        const teamCountry = separateCountries ? team.country?.trim().toLocaleLowerCase() || null : null;

        const openSlots = groups
          .map((group, index) => ({ group, index }))
          .filter(({ group, index }) => group.teams.length < sizes[index]);

        const noClubConflict = openSlots.filter(
          ({ group }) => !teamClub || !group.teams.some((other) => other.club?.trim().toLocaleLowerCase() === teamClub),
        );
        const afterClub = noClubConflict.length ? noClubConflict : openSlots;

        const noCountryConflict = afterClub.filter(
          ({ group }) => !teamCountry || !group.teams.some((other) => other.country?.trim().toLocaleLowerCase() === teamCountry),
        );
        const candidates = noCountryConflict.length ? noCountryConflict : afterClub;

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
    const conflicts = separateClubs ? fieldConflictsFor(groups, (team) => team.club) : [];
    const countryConflicts = separateCountries ? fieldConflictsFor(groups, (team) => team.country) : [];
    const index = equity(groups);
    const conflictPenalty =
      conflicts.reduce((sum, conflict) => sum + conflict.teamIds.length - 1, 0) * 1000 +
      countryConflicts.reduce((sum, conflict) => sum + conflict.teamIds.length - 1, 0) * 500;
    const score = conflictPenalty + (100 - index);
    if (score < bestScore) {
      bestScore = score;
      best = {
        seed,
        groups,
        clubConflicts: conflicts,
        ...(separateCountries ? { countryConflicts } : {}),
        equityIndex: index,
      };
    }
    if (conflicts.length === 0 && countryConflicts.length === 0 && index === 100) break;
  }

  return best!;
}
