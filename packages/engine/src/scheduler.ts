export interface SchedulableMatch {
  id: string;
  phasePosition: number;
  roundNumber: number;
  matchNumber: number;
  homeTeamId: string | null;
  awayTeamId: string | null;
  /** IDs of matches (or prior phase) that must finish before this match starts. */
  dependsOnMatchIds?: readonly string[];
  durationMin?: number;
  courtId?: string | null;
  scheduledAt?: string | null;
}

export interface CourtScheduleConfig {
  id: string;
  name: string;
  active: boolean;
}

export interface ScheduleBlockWindow {
  id: string;
  /** null means all courts are blocked during this window (e.g. lunch, ceremony). */
  courtId: string | null;
  startsAt: string;
  endsAt: string;
  reason?: string;
}

export interface DailyPlayWindow {
  date: string; // YYYY-MM-DD
  startHour: string; // HH:mm
  endHour: string; // HH:mm
}

export interface SchedulerOptions {
  courts: readonly CourtScheduleConfig[];
  days: readonly DailyPlayWindow[];
  blocks?: readonly ScheduleBlockWindow[];
  defaultDurationMin?: number;
  changeOverMin?: number;
  minRestMin?: number;
  slotStepMin?: number;
}

export type ConflictSeverity = "hard" | "soft";
export type ConflictKind =
  | "double_booked_team"
  | "court_occupied"
  | "dependency_before_source"
  | "in_blocked_window"
  | "outside_hours"
  | "insufficient_rest";

export interface ScheduleConflict {
  matchId: string;
  relatedMatchId?: string;
  severity: ConflictSeverity;
  kind: ConflictKind;
  message: string;
}

export interface ScheduledMatchResult {
  id: string;
  courtId: string | null;
  scheduledAt: string | null;
}

function toMs(iso: string): number {
  return new Date(iso).getTime();
}

function buildIso(date: string, hhmm: string): number {
  return new Date(`${date}T${hhmm}:00`).getTime();
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function isWithinPlayDays(startMs: number, endMs: number, days: readonly DailyPlayWindow[]): boolean {
  if (days.length === 0) return true;
  return days.some((day) => {
    const windowStart = buildIso(day.date, day.startHour);
    const windowEnd = buildIso(day.date, day.endHour);
    return startMs >= windowStart && endMs <= windowEnd;
  });
}

function hitsBlock(
  courtId: string,
  startMs: number,
  endMs: number,
  blocks: readonly ScheduleBlockWindow[],
): ScheduleBlockWindow | undefined {
  return blocks.find((block) => {
    if (block.courtId && block.courtId !== courtId) return false;
    return overlaps(startMs, endMs, toMs(block.startsAt), toMs(block.endsAt));
  });
}

export function validateSchedule(
  matches: readonly SchedulableMatch[],
  options: Pick<SchedulerOptions, "days" | "blocks" | "defaultDurationMin" | "changeOverMin" | "minRestMin">,
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  const defaultDuration = options.defaultDurationMin ?? 40;
  const changeOver = options.changeOverMin ?? 5;
  const minRest = options.minRestMin ?? 30;
  const blocks = options.blocks ?? [];
  const byId = new Map(matches.map((match) => [match.id, match] as const));

  const scheduled = matches.filter((match) => match.scheduledAt && match.courtId);
  for (let i = 0; i < scheduled.length; i += 1) {
    const a = scheduled[i];
    const aStart = toMs(a.scheduledAt!);
    const aDuration = a.durationMin ?? defaultDuration;
    const aEnd = aStart + aDuration * 60_000;
    const aOccupiedEnd = aEnd + changeOver * 60_000;

    if (!isWithinPlayDays(aStart, aEnd, options.days)) {
      conflicts.push({
        matchId: a.id,
        severity: "hard",
        kind: "outside_hours",
        message: `El partido #${a.matchNumber} está fuera del horario de jornada configurado.`,
      });
    }

    const block = hitsBlock(a.courtId!, aStart, aEnd, blocks);
    if (block) {
      conflicts.push({
        matchId: a.id,
        severity: "hard",
        kind: "in_blocked_window",
        message: `El partido #${a.matchNumber} coincide con un bloqueo (${block.reason ?? "cancha no disponible"}).`,
      });
    }

    for (const depId of a.dependsOnMatchIds ?? []) {
      const dep = byId.get(depId);
      if (!dep?.scheduledAt) continue;
      const depEnd = toMs(dep.scheduledAt) + (dep.durationMin ?? defaultDuration) * 60_000;
      if (aStart < depEnd) {
        conflicts.push({
          matchId: a.id,
          relatedMatchId: dep.id,
          severity: "hard",
          kind: "dependency_before_source",
          message: `El partido #${a.matchNumber} está programado antes de que termine el partido #${dep.matchNumber}.`,
        });
      }
    }

    for (let j = i + 1; j < scheduled.length; j += 1) {
      const b = scheduled[j];
      const bStart = toMs(b.scheduledAt!);
      const bDuration = b.durationMin ?? defaultDuration;
      const bEnd = bStart + bDuration * 60_000;
      const bOccupiedEnd = bEnd + changeOver * 60_000;

      if (a.courtId === b.courtId && overlaps(aStart, aOccupiedEnd, bStart, bOccupiedEnd)) {
        conflicts.push({
          matchId: a.id,
          relatedMatchId: b.id,
          severity: "hard",
          kind: "court_occupied",
          message: `Cancha ocupada: partidos #${a.matchNumber} y #${b.matchNumber} se solapan.`,
        });
      }

      const sharedTeam =
        (a.homeTeamId && (a.homeTeamId === b.homeTeamId || a.homeTeamId === b.awayTeamId)) ||
        (a.awayTeamId && (a.awayTeamId === b.homeTeamId || a.awayTeamId === b.awayTeamId));
      if (!sharedTeam) continue;

      if (overlaps(aStart, aEnd, bStart, bEnd)) {
        conflicts.push({
          matchId: a.id,
          relatedMatchId: b.id,
          severity: "hard",
          kind: "double_booked_team",
          message: `Un equipo figura al mismo tiempo en los partidos #${a.matchNumber} y #${b.matchNumber}.`,
        });
      } else {
        const gapMin = aEnd <= bStart ? (bStart - aEnd) / 60_000 : (aStart - bEnd) / 60_000;
        if (gapMin < minRest) {
          conflicts.push({
            matchId: a.id,
            relatedMatchId: b.id,
            severity: "soft",
            kind: "insufficient_rest",
            message: `Descanso menor a ${minRest} min entre partidos #${a.matchNumber} y #${b.matchNumber} (${Math.round(gapMin)} min).`,
          });
        }
      }
    }
  }

  return conflicts;
}

/** Greedy scheduler assigning matches by phase/round into the first valid court + time slot. */
export function autoScheduleMatches(
  matches: readonly SchedulableMatch[],
  options: SchedulerOptions,
): { scheduled: ScheduledMatchResult[]; unscheduledIds: string[] } {
  const activeCourts = options.courts.filter((court) => court.active);
  const defaultDuration = options.defaultDurationMin ?? 40;
  const changeOver = options.changeOverMin ?? 5;
  const minRest = options.minRestMin ?? 30;
  const stepMin = options.slotStepMin ?? 5;
  const blocks = options.blocks ?? [];

  const ordered = [...matches].sort((a, b) =>
    a.phasePosition - b.phasePosition || a.roundNumber - b.roundNumber || a.matchNumber - b.matchNumber,
  );

  // Build candidate slot start timestamps across play windows.
  const candidateTimes: number[] = [];
  for (const day of options.days) {
    const start = buildIso(day.date, day.startHour);
    const end = buildIso(day.date, day.endHour);
    for (let cursor = start; cursor < end; cursor += stepMin * 60_000) {
      candidateTimes.push(cursor);
    }
  }

  const assigned = new Map<string, { courtId: string; startMs: number; endMs: number }>();
  const results: ScheduledMatchResult[] = [];
  const unscheduledIds: string[] = [];

  for (const match of ordered) {
    if (match.courtId && match.scheduledAt) {
      const startMs = toMs(match.scheduledAt);
      const endMs = startMs + (match.durationMin ?? defaultDuration) * 60_000;
      assigned.set(match.id, { courtId: match.courtId, startMs, endMs });
      results.push({ id: match.id, courtId: match.courtId, scheduledAt: match.scheduledAt });
      continue;
    }

    const duration = match.durationMin ?? defaultDuration;
    let minAllowedStart = Number.NEGATIVE_INFINITY;
    for (const depId of match.dependsOnMatchIds ?? []) {
      const dep = assigned.get(depId);
      if (dep) minAllowedStart = Math.max(minAllowedStart, dep.endMs + minRest * 60_000);
    }

    let placed: { courtId: string; startMs: number; endMs: number } | null = null;
    for (const startMs of candidateTimes) {
      if (startMs < minAllowedStart) continue;
      const endMs = startMs + duration * 60_000;
      if (!isWithinPlayDays(startMs, endMs, options.days)) continue;

      // Check team conflicts & rest across already-assigned matches.
      const teamBusy = [...assigned.entries()].some(([otherId, slot]) => {
        const other = ordered.find((item) => item.id === otherId)!;
        const sharesTeam =
          (match.homeTeamId && (match.homeTeamId === other.homeTeamId || match.homeTeamId === other.awayTeamId)) ||
          (match.awayTeamId && (match.awayTeamId === other.homeTeamId || match.awayTeamId === other.awayTeamId));
        if (!sharesTeam) return false;
        const paddedStart = slot.startMs - minRest * 60_000;
        const paddedEnd = slot.endMs + minRest * 60_000;
        return overlaps(startMs, endMs, paddedStart, paddedEnd);
      });
      if (teamBusy) continue;

      for (const court of activeCourts) {
        if (hitsBlock(court.id, startMs, endMs, blocks)) continue;
        const courtOccupied = [...assigned.values()].some(
          (slot) =>
            slot.courtId === court.id &&
            overlaps(startMs, endMs + changeOver * 60_000, slot.startMs, slot.endMs + changeOver * 60_000),
        );
        if (!courtOccupied) {
          placed = { courtId: court.id, startMs, endMs };
          break;
        }
      }
      if (placed) break;
    }

    if (placed) {
      assigned.set(match.id, placed);
      results.push({ id: match.id, courtId: placed.courtId, scheduledAt: new Date(placed.startMs).toISOString() });
    } else {
      unscheduledIds.push(match.id);
      results.push({ id: match.id, courtId: null, scheduledAt: null });
    }
  }

  return { scheduled: results, unscheduledIds };
}

/** Shifts all matches on an optional court at or after `fromIso` by `deltaMinutes`. */
export function shiftSchedule<T extends { id: string; courtId?: string | null; scheduledAt?: string | null }>(
  matches: readonly T[],
  options: { courtId?: string | null; fromIso: string; deltaMinutes: number },
): T[] {
  const fromMs = toMs(options.fromIso);
  const deltaMs = options.deltaMinutes * 60_000;
  return matches.map((match) => {
    if (!match.scheduledAt) return match;
    if (options.courtId && match.courtId !== options.courtId) return match;
    const currentMs = toMs(match.scheduledAt);
    if (currentMs < fromMs) return match;
    return { ...match, scheduledAt: new Date(currentMs + deltaMs).toISOString() };
  });
}
