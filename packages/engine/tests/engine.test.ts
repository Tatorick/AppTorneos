import { describe, expect, it } from "vitest";
import {
  CLASSIFICATORY_BEST_OF_THREE,
  calculateStandings,
  balanceTeamsIntoGroups,
  resolveMatchParticipants,
  roundRobin,
  singleElimination,
  validateMatch,
  validateSet,
  type StandingMatch,
} from "../src/index.js";

const rules = CLASSIFICATORY_BEST_OF_THREE;

function score(id: string, home: string, away: string, homeSets: number, awaySets: number): StandingMatch {
  const sets = homeSets > awaySets
    ? Array.from({ length: homeSets }, (_, index) => index < awaySets ? { home: 20, away: 25 } : { home: 25, away: 20 })
    : Array.from({ length: awaySets }, (_, index) => index < homeSets ? { home: 25, away: 20 } : { home: 20, away: 25 });
  return { id, homeTeamId: home, awayTeamId: away, sets };
}

describe("roundRobin", () => {
  it("creates each pairing once and one bye round for an odd field", () => {
    const matches = roundRobin(["A", "B", "C", "D", "E"]);
    expect(matches).toHaveLength(10);
    expect(new Set(matches.map((match) => match.round)).size).toBe(5);
    expect(new Set(matches.map((match) => [match.home, match.away].sort().join(""))).size).toBe(10);
  });
});

describe("match validation", () => {
  it("accepts regulation set scores and rejects a one-point margin without a cap", () => {
    expect(validateSet({ home: 26, away: 24 }, 25, rules)).toEqual({ valid: true, winner: "home" });
    expect(validateSet({ home: 25, away: 24 }, 25, rules).valid).toBe(false);
  });

  it("validates a best-of-three final set to 15", () => {
    expect(validateMatch([
      { home: 25, away: 20 },
      { home: 20, away: 25 },
      { home: 16, away: 14 },
    ], rules)).toMatchObject({ valid: true, winner: "home", setsWon: { home: 2, away: 1 } });
  });
});

describe("calculateStandings", () => {
  it("ranks points and uses a head-to-head mini-table after aggregate criteria", () => {
    const teams = [
      { id: "A", name: "Alpha" },
      { id: "B", name: "Bravo" },
      { id: "C", name: "Charlie" },
      { id: "D", name: "Delta" },
    ];
    const matches = [
      score("ab", "A", "B", 2, 0),
      score("ac", "A", "C", 2, 0),
      score("bc", "B", "C", 2, 0),
      score("ad", "A", "D", 0, 2),
      score("bd", "B", "D", 2, 0),
    ];

    const table = calculateStandings(teams, matches, rules);
    expect(table.slice(0, 2).map((row) => row.teamId)).toEqual(["A", "B"]);
    expect(table[0].matchPoints).toBe(table[1].matchPoints);
    expect(table[0].decidedBy).toBe("head_to_head");
    expect(table[0].position).toBe(1);
    expect(table[1].position).toBe(2);
  });

  it("counts a walkover without adding sets or point ratios", () => {
    const table = calculateStandings(
      [{ id: "A", name: "Alpha" }, { id: "B", name: "Bravo" }],
      [{ id: "wo", homeTeamId: "A", awayTeamId: "B", sets: [], resultType: "walkover", winnerTeamId: "A" }],
      rules,
    );
    expect(table[0]).toMatchObject({ teamId: "A", matchesPlayed: 1, matchesWon: 1, matchPoints: 3, setsWon: 0, pointsWon: 0 });
    expect(table[1]).toMatchObject({ teamId: "B", matchesPlayed: 1, matchesLost: 1, matchPoints: 0, setsLost: 0, pointsLost: 0 });
  });

  it("rejects invalid results and duplicate teams", () => {
    expect(() => calculateStandings(
      [{ id: "A", name: "Alpha" }, { id: "A", name: "Again" }], [], rules,
    )).toThrow(/repetido/);
    expect(() => calculateStandings(
      [{ id: "A", name: "Alpha" }, { id: "B", name: "Bravo" }],
      [{ id: "bad", homeTeamId: "A", awayTeamId: "B", sets: [{ home: 25, away: 24 }] }],
      rules,
    )).toThrow(/Resultado inválido/);
  });
});

describe("singleElimination", () => {
  it("seeds a 5-team bracket, assigns byes to the top seeds, and resolves bye winners", () => {
    const bracket = singleElimination(
      [1, 2, 3, 4, 5].map((seed) => ({ id: `T${seed}`, seed })),
      { includeThirdPlace: true },
    );
    expect(bracket.bracketSize).toBe(8);
    expect(bracket.byeCount).toBe(3);
    expect(bracket.matchCount).toBe(5);
    expect(bracket.rounds).toHaveLength(3);

    const firstRound = bracket.rounds[0].matches;
    expect(firstRound.filter((match) => match.status === "bye").map((match) => match.autoAdvanceTeamId))
      .toEqual(["T1", "T2", "T3"]);
    const semi = bracket.rounds[1].matches[0];
    expect(resolveMatchParticipants(semi, bracket, new Map()).homeTeamId).toBe("T1");
    expect(bracket.thirdPlaceMatch?.home.type).toBe("loser_of");
  });

  it("rejects duplicate or out-of-range seeds", () => {
    expect(() => singleElimination([{ id: "A", seed: 1 }, { id: "B", seed: 1 }])).toThrow(/semilla 1/);
    expect(() => singleElimination([{ id: "A", seed: 3 }, { id: "B" }])).toThrow(/entre 1 y 2/);
  });
});

describe("balanceTeamsIntoGroups", () => {
  it("balances five levels and separates clubs with a repeatable seed", () => {
    const teams = [
      { id: "a1", name: "A1", club: "A", strength: 5 },
      { id: "a2", name: "A2", club: "A", strength: 4 },
      { id: "b1", name: "B1", club: "B", strength: 4 },
      { id: "b2", name: "B2", club: "B", strength: 3 },
      { id: "c1", name: "C1", club: "C", strength: 2 },
      { id: "c2", name: "C2", club: "C", strength: 1 },
    ];
    const first = balanceTeamsIntoGroups(teams, 3, 9472);
    const second = balanceTeamsIntoGroups(teams, 3, 9472);
    expect(first).toEqual(second);
    expect(first.groups.map((group) => group.teams.length)).toEqual([2, 2, 2]);
    expect(first.clubConflicts).toEqual([]);
    expect(first.equityIndex).toBeGreaterThan(70);
  });
});
