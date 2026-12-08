export interface DurationScenario {
  label: "optimista" | "normal" | "pesimista";
  minutesPerMatch: number;
  totalCourtHours: number;
  hoursPerCourt: number;
}

export interface DurationEstimate {
  matchCount: number;
  courtCount: number;
  scenarios: [DurationScenario, DurationScenario, DurationScenario];
}

export interface FormatProposal {
  id: string;
  name: string;
  summary: string;
  groupCount: number;
  groupSizes: number[];
  cupsCount: number;
  totalMatches: number;
  minMatchesPerTeam: number;
  maxMatchesPerTeam: number;
  estimate: DurationEstimate;
  fitsAvailableHours: boolean;
  suggestion: string | null;
}

export interface FormatAdvisorInput {
  teamCount: number;
  courtCount: number;
  availableHours: number;
  minMatchesPerTeam: number;
  matchDurationMin?: number;
  changeOverMin?: number;
}

export function estimateTournamentDuration(
  matchCount: number,
  courtCount: number,
  matchDurationMin = 40,
  changeOverMin = 5,
): DurationEstimate {
  const safeCourts = Math.max(1, courtCount);
  const optimisticPerMatch = Math.max(15, matchDurationMin - 5) + changeOverMin;
  const normalPerMatch = matchDurationMin + changeOverMin;
  const pessimisticPerMatch = matchDurationMin + 5 + changeOverMin;

  const toScenario = (label: DurationScenario["label"], minutesPerMatch: number): DurationScenario => {
    const totalCourtHours = Number(((matchCount * minutesPerMatch) / 60).toFixed(1));
    const hoursPerCourt = Number((totalCourtHours / safeCourts).toFixed(1));
    return { label, minutesPerMatch, totalCourtHours, hoursPerCourt };
  };

  return {
    matchCount,
    courtCount: safeCourts,
    scenarios: [
      toScenario("optimista", optimisticPerMatch),
      toScenario("normal", normalPerMatch),
      toScenario("pesimista", pessimisticPerMatch),
    ],
  };
}

function roundRobinMatchesCount(size: number): number {
  return size < 2 ? 0 : (size * (size - 1)) / 2;
}

function splitGroupSizes(teamCount: number, groupCount: number): number[] {
  const base = Math.floor(teamCount / groupCount);
  const remainder = teamCount % groupCount;
  return Array.from({ length: groupCount }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function proposeFormats(input: FormatAdvisorInput): FormatProposal[] {
  const {
    teamCount,
    courtCount,
    availableHours,
    minMatchesPerTeam,
    matchDurationMin = 40,
    changeOverMin = 5,
  } = input;

  if (teamCount < 2) return [];
  const proposals: FormatProposal[] = [];

  const buildProposal = (
    id: string,
    name: string,
    summary: string,
    groupCount: number,
    groupSizes: number[],
    cupsCount: number,
    totalMatches: number,
    minMatches: number,
    maxMatches: number,
  ): FormatProposal => {
    const estimate = estimateTournamentDuration(totalMatches, courtCount, matchDurationMin, changeOverMin);
    const normalHours = estimate.scenarios[1].hoursPerCourt;
    const fitsAvailableHours = normalHours <= availableHours;
    const suggestion = fitsAvailableHours
      ? null
      : `Faltan ${(normalHours - availableHours).toFixed(1)} h por cancha en escenario normal; considera sets a 20 puntos, tope en 25 o añadir una cancha.`;
    return {
      id,
      name,
      summary,
      groupCount,
      groupSizes,
      cupsCount,
      totalMatches,
      minMatchesPerTeam: minMatches,
      maxMatchesPerTeam: maxMatches,
      estimate,
      fitsAvailableHours,
      suggestion,
    };
  };

  // 1. Round robin único para torneos pequeños (<= 10)
  if (teamCount <= 10) {
    const total = roundRobinMatchesCount(teamCount);
    proposals.push(
      buildProposal(
        "round_robin",
        "Todos contra todos",
        `Liga única de ${teamCount} equipos (${teamCount - 1} partidos garantizados).`,
        1,
        [teamCount],
        0,
        total,
        teamCount - 1,
        teamCount - 1,
      ),
    );
  }

  // 2. Eliminación directa (mínimo 1 partido, útil cuando el tiempo es muy corto)
  if (teamCount >= 4) {
    proposals.push(
      buildProposal(
        "single_elim",
        "Eliminación directa + 3.º lugar",
        `Llave de eliminación directa para ${teamCount} equipos.`,
        0,
        [],
        1,
        teamCount,
        1,
        Math.ceil(Math.log2(teamCount)),
      ),
    );
  }

  // 3. Grupos + Playoffs (8 a 64 equipos)
  if (teamCount >= 6) {
    const targetGroupSize = teamCount >= 24 ? 4 : 4;
    const groupCount = Math.max(2, Math.round(teamCount / targetGroupSize));
    const sizes = splitGroupSizes(teamCount, groupCount);
    const groupMatches = sizes.reduce((sum, size) => sum + roundRobinMatchesCount(size), 0);
    const playoffTeams = Math.min(teamCount, groupCount * 2 >= 8 ? 8 : 4);
    const playoffMatches = playoffTeams; // incluye 3er lugar
    const minGroupMatches = Math.min(...sizes) - 1;
    const maxPlayoffRounds = Math.ceil(Math.log2(playoffTeams));

    proposals.push(
      buildProposal(
        "groups_playoffs",
        `Grupos (${groupCount}) + Playoffs Top ${playoffTeams}`,
        `${groupCount} grupos de ${Math.min(...sizes)}–${Math.max(...sizes)} equipos y llave final de ${playoffTeams}.`,
        groupCount,
        sizes,
        1,
        groupMatches + playoffMatches,
        minGroupMatches,
        Math.max(...sizes) - 1 + maxPlayoffRounds,
      ),
    );
  }

  // 4. Grupos + Copas Oro/Plata/Bronce/... (todos juegan hasta el final)
  if (teamCount >= 8) {
    const groupSizeTarget = teamCount >= 30 ? 5 : 4;
    const groupCount = Math.max(2, Math.round(teamCount / groupSizeTarget));
    const sizes = splitGroupSizes(teamCount, groupCount);
    const groupMatches = sizes.reduce((sum, size) => sum + roundRobinMatchesCount(size), 0);
    const cupsCount = Math.max(...sizes);
    // Cada copa juega eliminación directa (con 3er lugar si tiene >=4 equipos)
    const cupMatches = Array.from({ length: cupsCount }, (_, posIndex) => {
      const entrantsInCup = sizes.filter((size) => size > posIndex).length;
      if (entrantsInCup < 2) return 0;
      return entrantsInCup >= 4 ? entrantsInCup : entrantsInCup - 1;
    }).reduce((sum, count) => sum + count, 0);

    const minTotal = Math.min(...sizes) - 1 + 1;
    const maxTotal = Math.max(...sizes) - 1 + Math.ceil(Math.log2(groupCount));

    proposals.push(
      buildProposal(
        "groups_cups",
        `Grupos (${groupCount}) + ${cupsCount} Copas (Oro, Plata, Bronce…)`,
        `Fase inicial de ${groupCount} grupos y copas por posición para que todos jueguen hasta el final.`,
        groupCount,
        sizes,
        cupsCount,
        groupMatches + cupMatches,
        minTotal,
        maxTotal,
      ),
    );

    // 5. Doble fase de grupos + semifinales/final (ej. Copa Centenario 50 equipos -> 6-10 partidos)
    if (teamCount >= 20 && minMatchesPerTeam >= 6) {
      const cupSize = groupCount;
      const subGroupMatchesPerCup = splitGroupSizes(cupSize, 2).reduce((sum, s) => sum + roundRobinMatchesCount(s), 0);
      const totalSecondStage = cupsCount * (subGroupMatchesPerCup + 4);
      proposals.push(
        buildProposal(
          "two_stage_cups",
          `Doble fase de grupos + Copas (${cupsCount})`,
          `Fase 1 (${groupCount} grupos) + Fase 2 en grupos por copa + semifinales y finales (estilo Copa Centenario).`,
          groupCount,
          sizes,
          cupsCount,
          groupMatches + totalSecondStage,
          Math.min(...sizes) - 1 + 3,
          Math.max(...sizes) - 1 + Math.ceil(cupSize / 2) - 1 + 2,
        ),
      );
    }
  }

  return proposals.sort((a, b) => {
    const aMeetsMin = a.minMatchesPerTeam >= minMatchesPerTeam ? 0 : 1;
    const bMeetsMin = b.minMatchesPerTeam >= minMatchesPerTeam ? 0 : 1;
    if (aMeetsMin !== bMeetsMin) return aMeetsMin - bMeetsMin;
    const aFits = a.fitsAvailableHours ? 0 : 1;
    const bFits = b.fitsAvailableHours ? 0 : 1;
    if (aFits !== bFits) return aFits - bFits;
    return Math.abs(a.minMatchesPerTeam - minMatchesPerTeam) - Math.abs(b.minMatchesPerTeam - minMatchesPerTeam);
  });
}
