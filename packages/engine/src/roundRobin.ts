export interface RoundRobinMatch<T> {
  round: number;
  home: T;
  away: T;
}

export interface RoundRobinOptions {
  doubleRound?: boolean;
}

/** Builds a single or double round robin. For an odd number of entrants, one team rests each round. */
export function roundRobin<T>(entrants: readonly T[], options: RoundRobinOptions = {}): RoundRobinMatch<T>[] {
  if (entrants.length < 2) return [];

  const rotation: Array<T | null> = [...entrants];
  if (rotation.length % 2 === 1) rotation.push(null);

  const rounds = rotation.length - 1;
  const half = rotation.length / 2;
  const matches: RoundRobinMatch<T>[] = [];

  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < half; i += 1) {
      const home = rotation[i];
      const away = rotation[rotation.length - 1 - i];
      if (home !== null && away !== null) {
        matches.push({ round: round + 1, home, away });
      }
    }

    // Keep the first entrant fixed and rotate the remainder one position.
    const fixed = rotation[0];
    const moving = rotation.slice(1);
    moving.unshift(moving.pop()!);
    rotation.splice(0, rotation.length, fixed, ...moving);
  }

  if (options.doubleRound) {
    const firstLeg = [...matches];
    for (const match of firstLeg) {
      matches.push({ round: match.round + rounds, home: match.away, away: match.home });
    }
  }

  return matches;
}
