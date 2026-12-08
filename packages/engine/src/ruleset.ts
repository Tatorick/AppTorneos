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
};

export const FIVB_BEST_OF_FIVE: Ruleset = {
  ...CLASSIFICATORY_BEST_OF_THREE,
  name: "FIVB mejor de 5",
  bestOf: 5,
  matchPoints: {
    winWithoutDecider: 3,
    winByDecider: 2,
    lossByDecider: 1,
    lossStraight: 0,
    walkoverWin: 3,
    walkoverLoss: 0,
  },
};

