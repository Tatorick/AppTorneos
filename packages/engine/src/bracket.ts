export interface BracketEntrant {
  id: string;
  seed?: number;
}

export type BracketSlot =
  | { type: "team"; teamId: string; seed: number }
  | { type: "bye"; seed: number }
  | { type: "winner_of"; matchId: string }
  | { type: "loser_of"; matchId: string };

export interface BracketMatch {
  id: string;
  round: number;
  position: number;
  home: BracketSlot;
  away: BracketSlot;
  status: "pending" | "bye";
  /** Set for a bye fixture; downstream winner_of slots can resolve immediately. */
  autoAdvanceTeamId?: string;
}

export interface BracketRound {
  number: number;
  matches: BracketMatch[];
}

export interface SingleEliminationBracket {
  entrants: number;
  bracketSize: number;
  byeCount: number;
  matchCount: number;
  rounds: BracketRound[];
  thirdPlaceMatch?: BracketMatch;
}

export interface BracketMatchResult {
  winnerTeamId: string;
  loserTeamId: string;
}

export interface ResolvedMatchParticipants {
  homeTeamId: string | null;
  awayTeamId: string | null;
}

function nextPowerOfTwo(value: number): number {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

/** Returns standard seed positions, keeping the top seeds in opposite halves. */
function seedOrder(bracketSize: number): number[] {
  let order = [1, 2];
  for (let size = 4; size <= bracketSize; size *= 2) {
    order = order.flatMap((seed) => [seed, size + 1 - seed]);
  }
  return order;
}

function assignSeeds(entrants: readonly BracketEntrant[]): Map<number, BracketEntrant> {
  const ids = new Set<string>();
  const usedSeeds = new Set<number>();
  for (const entrant of entrants) {
    if (!entrant.id.trim()) throw new Error("Cada equipo debe tener un ID.");
    if (ids.has(entrant.id)) throw new Error(`El equipo '${entrant.id}' está repetido.`);
    ids.add(entrant.id);
    if (entrant.seed !== undefined) {
      if (!Number.isInteger(entrant.seed) || entrant.seed < 1 || entrant.seed > entrants.length) {
        throw new Error(`La semilla de '${entrant.id}' debe ser un entero entre 1 y ${entrants.length}.`);
      }
      if (usedSeeds.has(entrant.seed)) throw new Error(`La semilla ${entrant.seed} está asignada a más de un equipo.`);
      usedSeeds.add(entrant.seed);
    }
  }

  // Unseeded entrants retain input order and occupy the remaining seed numbers.
  let nextAvailable = 1;
  const bySeed = new Map<number, BracketEntrant>();
  for (const entrant of entrants) {
    let seed = entrant.seed;
    if (seed === undefined) {
      while (usedSeeds.has(nextAvailable)) nextAvailable += 1;
      seed = nextAvailable;
      usedSeeds.add(seed);
    }
    bySeed.set(seed, entrant);
  }
  return bySeed;
}

/**
 * Builds a complete single-elimination bracket. Seeded positions follow the
 * standard power-of-two pattern; unseeded teams fill vacant seeds in input order.
 */
export function singleElimination(
  entrants: readonly BracketEntrant[],
  options: { includeThirdPlace?: boolean } = {},
): SingleEliminationBracket {
  if (entrants.length < 2) throw new Error("La eliminación directa requiere al menos 2 equipos.");
  if (options.includeThirdPlace && entrants.length < 4) {
    throw new Error("El partido por el tercer lugar requiere al menos 4 equipos.");
  }

  const bracketSize = nextPowerOfTwo(entrants.length);
  const seeded = assignSeeds(entrants);
  const order = seedOrder(bracketSize);
  const rounds: BracketRound[] = [];
  const firstRound: BracketMatch[] = [];

  for (let index = 0; index < order.length; index += 2) {
    const homeSeed = order[index];
    const awaySeed = order[index + 1];
    const homeTeam = seeded.get(homeSeed);
    const awayTeam = seeded.get(awaySeed);
    const id = `r1-m${firstRound.length + 1}`;
    const home: BracketSlot = homeTeam
      ? { type: "team", teamId: homeTeam.id, seed: homeSeed }
      : { type: "bye", seed: homeSeed };
    const away: BracketSlot = awayTeam
      ? { type: "team", teamId: awayTeam.id, seed: awaySeed }
      : { type: "bye", seed: awaySeed };
    const autoAdvanceTeamId = homeTeam && !awayTeam
      ? homeTeam.id
      : awayTeam && !homeTeam
        ? awayTeam.id
        : undefined;

    firstRound.push({
      id,
      round: 1,
      position: firstRound.length + 1,
      home,
      away,
      status: autoAdvanceTeamId ? "bye" : "pending",
      ...(autoAdvanceTeamId ? { autoAdvanceTeamId } : {}),
    });
  }
  rounds.push({ number: 1, matches: firstRound });

  let previousRound = firstRound;
  let roundNumber = 2;
  while (previousRound.length > 1) {
    const nextRound: BracketMatch[] = [];
    for (let index = 0; index < previousRound.length; index += 2) {
      const position = nextRound.length + 1;
      nextRound.push({
        id: `r${roundNumber}-m${position}`,
        round: roundNumber,
        position,
        home: { type: "winner_of", matchId: previousRound[index].id },
        away: { type: "winner_of", matchId: previousRound[index + 1].id },
        status: "pending",
      });
    }
    rounds.push({ number: roundNumber, matches: nextRound });
    previousRound = nextRound;
    roundNumber += 1;
  }

  const finalRound = rounds[rounds.length - 1];
  const thirdPlaceMatch = options.includeThirdPlace
    ? {
        id: "third-place",
        round: finalRound.number,
        position: 2,
        home: { type: "loser_of", matchId: rounds[rounds.length - 2].matches[0].id } as const,
        away: { type: "loser_of", matchId: rounds[rounds.length - 2].matches[1].id } as const,
        status: "pending" as const,
      }
    : undefined;

  return {
    entrants: entrants.length,
    bracketSize,
    byeCount: bracketSize - entrants.length,
    matchCount: entrants.length - 1 + (thirdPlaceMatch ? 1 : 0),
    rounds,
    ...(thirdPlaceMatch ? { thirdPlaceMatch } : {}),
  };
}

/** Resolves fixed and symbolic slots from the bracket and recorded results. */
export function resolveMatchParticipants(
  match: BracketMatch,
  bracket: SingleEliminationBracket,
  results: ReadonlyMap<string, BracketMatchResult>,
): ResolvedMatchParticipants {
  const matchById = new Map(
    [...bracket.rounds.flatMap((round) => round.matches), ...(bracket.thirdPlaceMatch ? [bracket.thirdPlaceMatch] : [])]
      .map((item) => [item.id, item] as const),
  );

  const resolve = (slot: BracketSlot): string | null => {
    if (slot.type === "team") return slot.teamId;
    if (slot.type === "bye") return null;

    const source = matchById.get(slot.matchId);
    if (!source) throw new Error(`No existe el partido referenciado '${slot.matchId}'.`);
    if (slot.type === "winner_of" && source.autoAdvanceTeamId) return source.autoAdvanceTeamId;

    const result = results.get(slot.matchId);
    if (!result) return null;
    return slot.type === "winner_of" ? result.winnerTeamId : result.loserTeamId;
  };

  return { homeTeamId: resolve(match.home), awayTeamId: resolve(match.away) };
}
