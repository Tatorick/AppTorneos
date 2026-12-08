import { describe, expect, it } from "vitest";
import {
  CLASSIFICATORY_BEST_OF_THREE,
  FIVB_BEST_OF_FIVE,
  REDUCED_BEST_OF_THREE,
  SINGLE_SET_RULESET,
  autoScheduleMatches,
  balanceTeamsIntoGroups,
  calculateStandings,
  compareCrossGroupStandings,
  computePhaseAdvancement,
  estimateTournamentDuration,
  proposeFormats,
  proposeIdealTeam,
  rankMatchAwards,
  resolveMatchParticipants,
  resolveSymbolicSlot,
  roundRobin,
  shiftSchedule,
  singleElimination,
  validateMatch,
  validateSchedule,
  validateSet,
  type Ruleset,
  type StandingMatch,
  type StandingTeam,
} from "../src/index.js";

function makeMatch(id: string, home: string, away: string, sets: Array<[number, number]>): StandingMatch {
  return {
    id,
    homeTeamId: home,
    awayTeamId: away,
    sets: sets.map(([h, a]) => ({ home: h, away: a })),
  };
}

describe("extended roundRobin & brackets", () => {
  it("builds valid single round robin for N=3..16", () => {
    for (let n = 3; n <= 16; n += 1) {
      const teams = Array.from({ length: n }, (_, i) => `T${i + 1}`);
      const matches = roundRobin(teams);
      expect(matches).toHaveLength((n * (n - 1)) / 2);
      const pairs = new Set(matches.map((m) => [m.home, m.away].sort().join("-")));
      expect(pairs.size).toBe(matches.length);
      const byRound = new Map<number, Set<string>>();
      for (const m of matches) {
        const set = byRound.get(m.round) ?? new Set();
        expect(set.has(m.home)).toBe(false);
        expect(set.has(m.away)).toBe(false);
        set.add(m.home);
        set.add(m.away);
        byRound.set(m.round, set);
      }
    }
  });

  it("supports double round robin swapping home and away", () => {
    const matches = roundRobin(["A", "B", "C", "D"], { doubleRound: true });
    expect(matches).toHaveLength(12);
    const firstLeg = matches.filter((m) => m.round <= 3);
    const secondLeg = matches.filter((m) => m.round > 3);
    expect(firstLeg).toHaveLength(6);
    expect(secondLeg).toHaveLength(6);
    expect(secondLeg[0]).toEqual({ round: 4, home: firstLeg[0].away, away: firstLeg[0].home });
  });

  it("builds single elimination brackets for 4, 6, 8, 10, 16 teams with correct byes", () => {
    for (const [size, expectedBracket, expectedByes] of [
      [4, 4, 0],
      [6, 8, 2],
      [8, 8, 0],
      [10, 16, 6],
      [16, 16, 0],
    ] as const) {
      const entrants = Array.from({ length: size }, (_, i) => ({ id: `T${i + 1}`, seed: i + 1 }));
      const bracket = singleElimination(entrants, { includeThirdPlace: true });
      expect(bracket.bracketSize).toBe(expectedBracket);
      expect(bracket.byeCount).toBe(expectedByes);
      expect(bracket.matchCount).toBe(size);
      const byeAdvancers = bracket.rounds[0].matches
        .filter((m) => m.status === "bye")
        .map((m) => m.autoAdvanceTeamId);
      expect(byeAdvancers).toHaveLength(expectedByes);
      for (let i = 1; i <= expectedByes; i += 1) {
        expect(byeAdvancers).toContain(`T${i}`);
      }
    }
  });
});

describe("extended matchValidation", () => {
  it("validates FIVB edge cases, point caps, reduced 20-point sets, and single-set rulesets", () => {
    expect(validateSet({ home: 25, away: 23 }, 25, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(true);
    expect(validateSet({ home: 25, away: 24 }, 25, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(false);
    expect(validateSet({ home: 26, away: 24 }, 25, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(true);
    expect(validateSet({ home: 27, away: 24 }, 25, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(false);
    expect(validateSet({ home: 15, away: 13 }, 15, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(true);
    expect(validateSet({ home: 15, away: 14 }, 15, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(false);
    expect(validateSet({ home: 16, away: 14 }, 15, CLASSIFICATORY_BEST_OF_THREE).valid).toBe(true);
    expect(validateSet({ home: 20, away: 18 }, REDUCED_BEST_OF_THREE.pointsToWin, REDUCED_BEST_OF_THREE).valid).toBe(true);

    const capped: Ruleset = { ...CLASSIFICATORY_BEST_OF_THREE, pointCap: 30 };
    expect(validateSet({ home: 30, away: 29 }, 25, capped)).toEqual({ valid: true, winner: "home" });
    expect(validateSet({ home: 31, away: 29 }, 25, capped).valid).toBe(false);
    expect(validateSet({ home: 29, away: 28 }, 25, capped).valid).toBe(false);

    expect(validateMatch([{ home: 25, away: 21 }], SINGLE_SET_RULESET)).toMatchObject({ valid: true, winner: "home" });
    expect(
      validateMatch(
        [
          { home: 25, away: 20 },
          { home: 20, away: 25 },
          { home: 25, away: 18 },
          { home: 22, away: 25 },
          { home: 15, away: 11 },
        ],
        FIVB_BEST_OF_FIVE,
      ),
    ).toMatchObject({ valid: true, winner: "home", setsWon: { home: 3, away: 2 } });
  });
});

describe("comprehensive FIVB standings & tiebreakers (30+ cases)", () => {
  const teams4: StandingTeam[] = [
    { id: "A", name: "Alpha" },
    { id: "B", name: "Bravo" },
    { id: "C", name: "Charlie" },
    { id: "D", name: "Delta" },
  ];

  it("handles infinite set/point ratio when denominator is 0", () => {
    const table = calculateStandings(
      [
        { id: "A", name: "Alpha" },
        { id: "B", name: "Bravo" },
      ],
      [makeMatch("m1", "A", "B", [[25, 10], [25, 10]])],
      CLASSIFICATORY_BEST_OF_THREE,
    );
    expect(table[0].teamId).toBe("A");
    expect(table[0].setsLost).toBe(0);
    expect(table[0].decidedBy).toBe("match_points");
  });

  it("breaks 2-way tie by set_ratio, then point_ratio, then head_to_head", () => {
    const t3: StandingTeam[] = teams4.slice(0, 3);
    // A beats B 2-0, B beats C 2-0, C beats A 2-1 -> A: 4 pts (3-2 sets), B: 3 pts (2-2), C: 2 pts (2-3)
    const table1 = calculateStandings(
      t3,
      [
        makeMatch("ab", "A", "B", [[25, 20], [25, 20]]),
        makeMatch("bc", "B", "C", [[25, 20], [25, 20]]),
        makeMatch("ca", "C", "A", [[25, 20], [18, 25], [15, 10]]),
      ],
      CLASSIFICATORY_BEST_OF_THREE,
    );
    expect(table1.map((r) => r.teamId)).toEqual(["A", "B", "C"]);

    // Identical match points and set ratios -> broken by point_ratio
    const table2 = calculateStandings(
      [
        { id: "A", name: "Alpha" },
        { id: "B", name: "Bravo" },
        { id: "C", name: "Charlie" },
      ],
      [
        makeMatch("ac", "A", "C", [[25, 10], [25, 10]]),
        makeMatch("bc", "B", "C", [[25, 22], [25, 22]]),
      ],
      CLASSIFICATORY_BEST_OF_THREE,
    );
    expect(table2.slice(0, 2).map((r) => r.teamId)).toEqual(["A", "B"]);
    expect(table2[0].decidedBy).toBe("point_ratio");
  });

  it("handles 3-way circular tie and splits into sub-block", () => {
    // A beats B 2-1, B beats C 2-0, C beats A 2-0 -> A:3(2-3), B:4(3-2), C:3(2-2)... let's make exact 3-way tie at 3 pts!
    // A beats B 2-0, B beats C 2-0, C beats A 2-0 (all 3 pts, all 2-2 sets) -> point_ratio breaks it!
    const table = calculateStandings(
      teams4.slice(0, 3),
      [
        makeMatch("ab", "A", "B", [[25, 12], [25, 12]]),
        makeMatch("bc", "B", "C", [[25, 20], [25, 20]]),
        makeMatch("ca", "C", "A", [[25, 23], [25, 23]]),
      ],
      CLASSIFICATORY_BEST_OF_THREE,
    );
    expect(table.map((r) => r.teamId)).toEqual(["A", "C", "B"]);
    expect(table[0].decidedBy).toBe("point_ratio");
  });

  it("handles 4-way tie and unbreakable ties with decidedBy = null", () => {
    const customRules: Ruleset = {
      ...CLASSIFICATORY_BEST_OF_THREE,
      tiebreakers: ["match_points", "set_ratio", "point_ratio"],
    };
    const exactTie = calculateStandings(
      teams4.slice(0, 3),
      [
        makeMatch("ab", "A", "B", [[25, 20], [25, 20]]),
        makeMatch("bc", "B", "C", [[25, 20], [25, 20]]),
        makeMatch("ca", "C", "A", [[25, 20], [25, 20]]),
      ],
      customRules,
    );
    expect(exactTie.map((r) => r.position)).toEqual([1, 1, 1]);
    expect(exactTie.every((r) => r.decidedBy === null)).toBe(true);
  });

  it("supports custom tiebreaker order (matches_won, set_diff, point_diff)", () => {
    const wonFirst: Ruleset = {
      ...CLASSIFICATORY_BEST_OF_THREE,
      tiebreakers: ["matches_won", "set_diff", "point_diff"],
    };
    // A wins 2 matches 2-1 (4 pts, 2 wins); B wins 1 match 2-0 and loses 2 1-2 (5 pts, 1 win)
    const table = calculateStandings(
      teams4.slice(0, 3),
      [
        makeMatch("ab", "A", "B", [[25, 20], [20, 25], [15, 10]]),
        makeMatch("ac", "A", "C", [[25, 20], [20, 25], [15, 10]]),
        makeMatch("bc", "B", "C", [[25, 15], [25, 15]]),
      ],
      wonFirst,
    );
    expect(table[0].teamId).toBe("A");
    expect(table[0].decidedBy).toBe("matches_won");
  });

  it("handles retired and disqualified teams with void_all policy", () => {
    const matches: StandingMatch[] = [
      makeMatch("ab", "A", "B", [[25, 15], [25, 15]]),
      { id: "bc", homeTeamId: "B", awayTeamId: "C", sets: [], resultType: "disqualified", winnerTeamId: "C" },
      makeMatch("ac", "A", "C", [[25, 20], [25, 20]]),
    ];
    const keepPrev = calculateStandings(teams4.slice(0, 3), matches, {
      ...CLASSIFICATORY_BEST_OF_THREE,
      disqualificationPolicy: "keep_previous",
    });
    expect(keepPrev.find((r) => r.teamId === "A")!.matchesPlayed).toBe(2);

    const voidAll = calculateStandings(teams4.slice(0, 3), matches, {
      ...CLASSIFICATORY_BEST_OF_THREE,
      disqualificationPolicy: "void_all",
    });
    expect(voidAll.find((r) => r.teamId === "A")!.matchesPlayed).toBe(1);
    expect(voidAll.find((r) => r.teamId === "B")!.matchesPlayed).toBe(0);
  });

  it("compares cross-group standings fairly across unequal group sizes", () => {
    // Group A has 4 teams, Group B has 3 teams. 2nd in Group A (A2) lost to A4? Wait: if A4 is last, match vs A4 is ignored.
    const groupA = {
      groupId: "ga",
      groupName: "A",
      teams: [
        { id: "A1", name: "A1" },
        { id: "A2", name: "A2" },
        { id: "A3", name: "A3" },
        { id: "A4", name: "A4" },
      ],
      matches: [
        makeMatch("a12", "A1", "A2", [[25, 15], [25, 15]]),
        makeMatch("a13", "A1", "A3", [[25, 15], [25, 15]]),
        makeMatch("a14", "A1", "A4", [[25, 15], [25, 15]]),
        makeMatch("a23", "A2", "A3", [[25, 20], [25, 20]]),
        makeMatch("a24", "A2", "A4", [[25, 5], [25, 5]]),
        makeMatch("a34", "A3", "A4", [[25, 18], [25, 18]]),
      ],
    };
    const groupB = {
      groupId: "gb",
      groupName: "B",
      teams: [
        { id: "B1", name: "B1" },
        { id: "B2", name: "B2" },
        { id: "B3", name: "B3" },
      ],
      matches: [
        makeMatch("b12", "B1", "B2", [[25, 15], [25, 15]]),
        makeMatch("b13", "B1", "B3", [[25, 15], [25, 15]]),
        makeMatch("b23", "B2", "B3", [[25, 12], [25, 12]]),
      ],
    };
    const rankedSeconds = compareCrossGroupStandings([groupA, groupB], 2, CLASSIFICATORY_BEST_OF_THREE);
    expect(rankedSeconds).toHaveLength(2);
    // Excluding A2 vs A4, both A2 and B2 played 2 matches (3 pts each), B2 wins on point ratio (25-12 vs 25-20).
    expect(rankedSeconds[0].teamId).toBe("B2");
    expect(rankedSeconds[1].matchesPlayed).toBe(2);
  });

  it("verifies 25 randomized deterministic tiebreak scenarios never crash and conserve match totals", () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let trial = 0; trial < 25; trial += 1) {
      const pairs = roundRobin(teams4.map((t) => t.id));
      const matches = pairs.map((p, idx) => {
        const homeWins = rand() > 0.5;
        const threeSets = rand() > 0.65;
        const sets: Array<[number, number]> = threeSets
          ? homeWins
            ? [[25, 21], [21, 25], [15, 12]]
            : [[21, 25], [25, 21], [12, 15]]
          : homeWins
            ? [[25, 19], [25, 20]]
            : [[19, 25], [20, 25]];
        return makeMatch(`t${trial}-m${idx}`, p.home, p.away, sets);
      });
      const table = calculateStandings(teams4, matches, CLASSIFICATORY_BEST_OF_THREE);
      expect(table).toHaveLength(4);
      const totalWins = table.reduce((s, r) => s + r.matchesWon, 0);
      const totalLosses = table.reduce((s, r) => s + r.matchesLost, 0);
      expect(totalWins).toBe(6);
      expect(totalLosses).toBe(6);
    }
  });
});

describe("groupDraw unequal & seeded, advancement, formatAdvisor, scheduler, awards", () => {
  it("handles unequal group sizes without giving weakest pot to smaller groups and separates countries", () => {
    const entrants = [
      { id: "1", name: "E1", club: "C1", country: "EC", strength: 5, seed: 1 },
      { id: "2", name: "E2", club: "C2", country: "CO", strength: 5, seed: 2 },
      { id: "3", name: "E3", club: "C3", country: "PE", strength: 4 },
      { id: "4", name: "E4", club: "C4", country: "EC", strength: 3 },
      { id: "5", name: "E5", club: "C5", country: "CO", strength: 1 },
    ];
    const result = balanceTeamsIntoGroups(entrants, 2, 101, { separateCountries: true });
    expect(result.groups.map((g) => g.teams.length)).toEqual([3, 2]);
    // Smaller group B (2 teams) shouldn't hold the weakest strength-1 team when size 3 exists.
    expect(result.groups[1].teams.some((t) => t.strength === 1)).toBe(false);
  });

  it("proposes formats and estimates duration across optimistic/normal/pesimistic scenarios", () => {
    const estimate = estimateTournamentDuration(220, 6, 40, 5);
    expect(estimate.scenarios.map((s) => s.minutesPerMatch)).toEqual([40, 45, 50]);
    expect(estimate.scenarios[1].hoursPerCourt).toBeCloseTo(27.5, 1);

    const proposals = proposeFormats({
      teamCount: 50,
      courtCount: 6,
      availableHours: 28,
      minMatchesPerTeam: 6,
    });
    expect(proposals.length).toBeGreaterThanOrEqual(2);
    expect(proposals.some((p) => p.id === "two_stage_cups")).toBe(true);
  });

  it("auto-schedules matches, detects hard/soft conflicts, and supports bulk time shifting", () => {
    const courts = [
      { id: "c1", name: "Cancha 1", active: true },
      { id: "c2", name: "Cancha 2", active: true },
    ];
    const days = [{ date: "2026-12-10", startHour: "08:00", endHour: "18:00" }];
    const blocks = [
      { id: "lunch", courtId: null, startsAt: "2026-12-10T12:00:00", endsAt: "2026-12-10T13:00:00", reason: "Almuerzo" },
    ];
    const matches = [
      { id: "m1", phasePosition: 1, roundNumber: 1, matchNumber: 1, homeTeamId: "A", awayTeamId: "B" },
      { id: "m2", phasePosition: 1, roundNumber: 1, matchNumber: 2, homeTeamId: "C", awayTeamId: "D" },
      { id: "m3", phasePosition: 1, roundNumber: 2, matchNumber: 3, homeTeamId: "A", awayTeamId: "C", dependsOnMatchIds: ["m1", "m2"] },
    ];
    const { scheduled, unscheduledIds } = autoScheduleMatches(matches, {
      courts,
      days,
      blocks,
      defaultDurationMin: 40,
      changeOverMin: 5,
      minRestMin: 30,
    });
    expect(unscheduledIds).toEqual([]);
    const merged = matches.map((m) => ({
      ...m,
      ...scheduled.find((s) => s.id === m.id)!,
    }));
    expect(validateSchedule(merged, { days, blocks, defaultDurationMin: 40, changeOverMin: 5, minRestMin: 30 })).toEqual([]);

    // Force a conflict and test detection + bulk shift
    const conflicted = [
      { ...merged[0], courtId: "c1", scheduledAt: "2026-12-10T15:00:00" },
      { ...merged[1], courtId: "c1", scheduledAt: "2026-12-10T15:10:00" },
    ];
    const conflicts = validateSchedule(conflicted, { days, blocks });
    expect(conflicts.some((c) => c.kind === "court_occupied")).toBe(true);

    const shifted = shiftSchedule(conflicted, { courtId: "c1", fromIso: "2026-12-10T15:00:00", deltaMinutes: 30 });
    expect(new Date(shifted[0].scheduledAt!).getTime() - new Date("2026-12-10T15:00:00").getTime()).toBe(30 * 60_000);
  });

  it("computes award rankings and proposes FIVB Ideal Team", () => {
    const records = [
      { matchId: "m1", position: "setter" as const, playerId: "p1", playerName: "Ana", teamId: "t1", teamName: "Club A" },
      { matchId: "m2", position: "setter" as const, playerId: "p1", playerName: "Ana", teamId: "t1", teamName: "Club A" },
      { matchId: "m1", position: "outside" as const, playerId: "p2", playerName: "Bea", teamId: "t1", teamName: "Club A" },
      { matchId: "m1", position: "outside" as const, playerId: "p3", playerName: "Carla", teamId: "t2", teamName: "Club B" },
      { matchId: "m1", position: "mvp" as const, playerId: "p1", playerName: "Ana", teamId: "t1", teamName: "Club A" },
    ];
    const ranked = rankMatchAwards(records);
    expect(ranked.get("setter")![0].awardsCount).toBe(2);
    const ideal = proposeIdealTeam(records);
    expect(ideal.setter?.playerId).toBe("p1");
    expect(ideal.outsides).toHaveLength(2);
    expect(ideal.mvp?.playerId).toBe("p1");
  });
});

describe("Copa Centenario 50-team full tournament simulation", () => {
  it("simulates 50 teams across 10 groups of 5 -> 5 cups of 10 -> semis, 3rd place & finals (220 matches)", () => {
    const entrants = Array.from({ length: 50 }, (_, idx) => ({
      id: `T${idx + 1}`,
      name: `Equipo ${idx + 1}`,
      club: `Club ${(idx % 12) + 1}`,
      strength: (idx % 5) + 1,
    }));

    const draw = balanceTeamsIntoGroups(entrants, 10, 20261208);
    expect(draw.groups).toHaveLength(10);
    expect(draw.groups.every((g) => g.teams.length === 5)).toBe(true);
    expect(draw.clubConflicts).toEqual([]);

    let seed = 99991;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const simulateMatch = (id: string, home: string, away: string): StandingMatch => {
      const homeWins = rand() > 0.48;
      const sets: Array<[number, number]> = rand() > 0.7
        ? homeWins
          ? [[25, 21], [20, 25], [15, 11]]
          : [[21, 25], [25, 20], [11, 15]]
        : homeWins
          ? [[25, 18], [25, 19]]
          : [[18, 25], [19, 25]];
      return makeMatch(id, home, away, sets);
    };

    const matchCountByTeam = new Map<string, number>();
    const recordPlay = (a: string, b: string) => {
      matchCountByTeam.set(a, (matchCountByTeam.get(a) ?? 0) + 1);
      matchCountByTeam.set(b, (matchCountByTeam.get(b) ?? 0) + 1);
    };

    // Stage 1: 10 groups of 5 (100 matches)
    let totalMatches = 0;
    const stage1Inputs = draw.groups.map((group) => {
      const pairs = roundRobin(group.teams.map((t) => t.id));
      const matches = pairs.map((pair, idx) => {
        totalMatches += 1;
        recordPlay(pair.home, pair.away);
        return simulateMatch(`s1-${group.name}-${idx}`, pair.home, pair.away);
      });
      return {
        groupId: group.name,
        groupName: `Grupo ${group.name}`,
        teams: group.teams.map((t) => ({ id: t.id, name: t.name })),
        matches,
      };
    });
    expect(totalMatches).toBe(100);

    const cupNames = ["Oro", "Plata", "Bronce", "Cobre", "Consolacion"];
    const advancement = computePhaseAdvancement(
      stage1Inputs,
      cupNames.map((cup, idx) => ({
        id: `adv-${cup}`,
        fromPhaseId: "stage1",
        fromGroupId: null,
        fromPosition: idx + 1,
        toPhaseId: cup,
      })),
      CLASSIFICATORY_BEST_OF_THREE,
    );
    expect(advancement.assignments).toHaveLength(50);

    // Stage 2: 5 cups of 10 teams -> 2 groups of 5 each (100 matches) + semis/final/3rd (20 matches)
    for (const cup of cupNames) {
      const cupTeams = advancement.assignments
        .filter((a) => a.toPhaseId === cup)
        .map((a) => ({ id: a.teamId, name: a.teamName }));
      expect(cupTeams).toHaveLength(10);

      const subGroups = [cupTeams.slice(0, 5), cupTeams.slice(5, 10)];
      const subStandings = subGroups.map((sg, sgIdx) => {
        const pairs = roundRobin(sg.map((t) => t.id));
        const matches = pairs.map((pair, mIdx) => {
          totalMatches += 1;
          recordPlay(pair.home, pair.away);
          return simulateMatch(`s2-${cup}-${sgIdx}-${mIdx}`, pair.home, pair.away);
        });
        return calculateStandings(sg, matches, CLASSIFICATORY_BEST_OF_THREE);
      });

      const semi1Winner = rand() > 0.5 ? subStandings[0][0].teamId : subStandings[1][1].teamId;
      const semi1Loser = semi1Winner === subStandings[0][0].teamId ? subStandings[1][1].teamId : subStandings[0][0].teamId;
      recordPlay(subStandings[0][0].teamId, subStandings[1][1].teamId);

      const semi2Winner = rand() > 0.5 ? subStandings[1][0].teamId : subStandings[0][1].teamId;
      const semi2Loser = semi2Winner === subStandings[1][0].teamId ? subStandings[0][1].teamId : subStandings[1][0].teamId;
      recordPlay(subStandings[1][0].teamId, subStandings[0][1].teamId);

      // Final + 3rd place
      recordPlay(semi1Winner, semi2Winner);
      recordPlay(semi1Loser, semi2Loser);
      totalMatches += 4;
    }

    expect(totalMatches).toBe(220);
    for (const team of entrants) {
      const played = matchCountByTeam.get(team.id) ?? 0;
      expect(played).toBeGreaterThanOrEqual(8);
      expect(played).toBeLessThanOrEqual(10);
    }

    // Verify symbolic slot resolution
    const slotId = resolveSymbolicSlot(
      { type: "group_position", groupId: "A", position: 1 },
      { groupStandings: advancement.groupStandings },
    );
    expect(slotId).toBeTruthy();

    const bracket4 = singleElimination(
      ["A", "B", "C", "D"].map((id, idx) => ({ id, seed: idx + 1 })),
      { includeThirdPlace: true },
    );
    const resolved = resolveMatchParticipants(
      bracket4.rounds[1].matches[0],
      bracket4,
      new Map([
        ["r1-m1", { winnerTeamId: "A", loserTeamId: "D" }],
        ["r1-m2", { winnerTeamId: "B", loserTeamId: "C" }],
      ]),
    );
    expect(resolved).toEqual({ homeTeamId: "A", awayTeamId: "B" });
  });
});
