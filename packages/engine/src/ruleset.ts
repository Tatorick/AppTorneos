export type TeamId = string;

export type TieBreaker =
  | "match_points"
  | "matches_won"
  | "set_ratio"
  | "point_ratio"
  | "head_to_head"
  | "set_diff"
  | "point_diff"
  | "draw";

export interface MatchPoints {
  winWithoutDecider: number;
  winByDecider: number;
  lossByDecider: number;
  lossStraight: number;
  walkoverWin: number;
  walkoverLoss: number;
}

export type DisqualificationPolicy = "keep_previous" | "void_all";

export interface Ruleset {
  name: string;
  bestOf: 1 | 3 | 5;
  pointsToWin: number;
  deciderPoints: number;
  winBy: number;
  /** null means no upper limit. A numeric cap ends a set at that score, including a one-point margin. */
  pointCap: number | null;
  matchPoints: MatchPoints;
  tiebreakers: TieBreaker[];
  matchDurationMin: number;
  restBetweenMatchesMin: number;
  disqualificationPolicy?: DisqualificationPolicy;
}

export const CLASSIFICATORY_BEST_OF_THREE: Ruleset = {
  name: "Clasificatorio mejor de 3",
  bestOf: 3,
  pointsToWin: 25,
  deciderPoints: 15,
  winBy: 2,
  pointCap: null,
  matchPoints: {
    winWithoutDecider: 3,
    winByDecider: 2,
    lossByDecider: 1,
    lossStraight: 0,
    walkoverWin: 3,
    walkoverLoss: 0,
  },
  tiebreakers: ["match_points", "set_ratio", "point_ratio", "head_to_head", "draw"],
  matchDurationMin: 40,
  restBetweenMatchesMin: 30,
  disqualificationPolicy: "keep_previous",
};

export const REDUCED_BEST_OF_THREE: Ruleset = {
  ...CLASSIFICATORY_BEST_OF_THREE,
  name: "Clasificatorio reducido (20 pts)",
  pointsToWin: 20,
  deciderPoints: 15,
  matchDurationMin: 35,
};

export const FIVB_BEST_OF_FIVE: Ruleset = {
  ...CLASSIFICATORY_BEST_OF_THREE,
  name: "FIVB mejor de 5",
  bestOf: 5,
  matchDurationMin: 75,
  restBetweenMatchesMin: 45,
};

export const SINGLE_SET_RULESET: Ruleset = {
  name: "Set único",
  bestOf: 1,
  pointsToWin: 25,
  deciderPoints: 25,
  winBy: 2,
  pointCap: null,
  matchPoints: {
    winWithoutDecider: 2,
    winByDecider: 2,
    lossByDecider: 0,
    lossStraight: 0,
    walkoverWin: 2,
    walkoverLoss: 0,
  },
  tiebreakers: ["match_points", "point_diff", "point_ratio", "head_to_head", "draw"],
  matchDurationMin: 25,
  restBetweenMatchesMin: 20,
  disqualificationPolicy: "keep_previous",
};

export const RULESET_TEMPLATES: readonly Ruleset[] = [
  CLASSIFICATORY_BEST_OF_THREE,
  REDUCED_BEST_OF_THREE,
  FIVB_BEST_OF_FIVE,
  SINGLE_SET_RULESET,
];

