import type { Ruleset } from "./ruleset.js";

export interface SetScore {
  home: number;
  away: number;
}

export type SetValidation =
  | { valid: true; winner: "home" | "away" }
  | { valid: false; reason: string };

export type MatchValidation =
  | { valid: true; winner: "home" | "away"; setsWon: { home: number; away: number } }
  | { valid: false; reason: string };

export function validateSet(score: SetScore, target: number, rules: Pick<Ruleset, "winBy" | "pointCap">): SetValidation {
  const { home, away } = score;
  if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0) {
    return { valid: false, reason: "Los puntos deben ser enteros no negativos." };
  }
  if (home === away) return { valid: false, reason: "Un set no puede terminar empatado." };

  const high = Math.max(home, away);
  const low = Math.min(home, away);
  if (rules.pointCap !== null && high > rules.pointCap) {
    return { valid: false, reason: "El resultado supera el tope de puntos." };
  }
  if (high < target) return { valid: false, reason: "Ningún equipo alcanzó el puntaje objetivo." };

  // Under a configured hard cap, reaching the cap ends the set even if the lead is one point.
  const winsAtCap = rules.pointCap !== null && high === rules.pointCap;
  if (!winsAtCap) {
    if (high === target && high - low < rules.winBy) {
      return { valid: false, reason: `Se debe ganar por al menos ${rules.winBy} puntos.` };
    }
    if (high > target && high - low !== rules.winBy) {
      return { valid: false, reason: `Al superar ${target} puntos, el set termina exactamente con diferencia de ${rules.winBy}.` };
    }
  }

  return { valid: true, winner: home > away ? "home" : "away" };
}

export function validateMatch(sets: readonly SetScore[], rules: Ruleset): MatchValidation {
  const setsNeeded = Math.ceil(rules.bestOf / 2);
  if (sets.length < setsNeeded || sets.length > rules.bestOf) {
    return { valid: false, reason: `Un partido al mejor de ${rules.bestOf} requiere entre ${setsNeeded} y ${rules.bestOf} sets.` };
  }

  let homeSets = 0;
  let awaySets = 0;
  for (const [index, score] of sets.entries()) {
    const isDecider = rules.bestOf > 1 && index === rules.bestOf - 1;
    const target = isDecider ? rules.deciderPoints : rules.pointsToWin;
    const result = validateSet(score, target, rules);
    if (!result.valid) return { valid: false, reason: `Set ${index + 1}: ${result.reason}` };
    if (result.winner === "home") homeSets += 1;
    else awaySets += 1;

    if (homeSets === setsNeeded || awaySets === setsNeeded) {
      if (index !== sets.length - 1) return { valid: false, reason: "No se pueden registrar sets después de que el partido termina." };
      return { valid: true, winner: homeSets > awaySets ? "home" : "away", setsWon: { home: homeSets, away: awaySets } };
    }
  }

  return { valid: false, reason: "Los sets registrados no determinan un ganador." };
}
