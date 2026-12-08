import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import * as XLSX from "xlsx";
import type { TeamStanding } from "@torneos/engine";

export interface ExportMatchRow {
  matchNumber: number;
  phaseName: string;
  roundLabel: string;
  courtName: string;
  scheduledAt: string | null;
  homeName: string;
  awayName: string;
  status: string;
  setsText: string;
  winnerName: string;
}

export interface ExportTeamRow {
  name: string;
  club: string;
  city: string;
  country: string;
  coach: string;
  status: string;
  paymentStatus: string;
  playersCount: number;
}

export interface ScoresheetMatchData {
  tournamentName: string;
  category: string;
  gender: string;
  city: string;
  venue: string;
  matchNumber: number;
  phaseName: string;
  roundLabel: string;
  courtName: string;
  scheduledAt: string | null;
  homeTeamName: string;
  awayTeamName: string;
  homeRoster: Array<{ jerseyNumber: number | null; fullName: string; isCaptain: boolean; isLibero: boolean }>;
  awayRoster: Array<{ jerseyNumber: number | null; fullName: string; isCaptain: boolean; isLibero: boolean }>;
}

export async function makeQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 320,
    margin: 2,
    color: { dark: "#183b32", light: "#fbfcf9" },
  });
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exports complete tournament workbook (Teams, Matches, Standings, Awards) to Excel. */
export function exportTournamentExcel(input: {
  tournamentName: string;
  teams: ExportTeamRow[];
  matches: ExportMatchRow[];
  standingsByGroup: Array<{ groupName: string; rows: TeamStanding[] }>;
  awards: Array<{ award: string; playerName: string; teamName: string; note: string }>;
}): void {
  const wb = XLSX.utils.book_new();

  const teamsSheet = XLSX.utils.json_to_sheet(
    input.teams.map((t) => ({
      Equipo: t.name,
      Club: t.club,
      Ciudad: t.city,
      Pais: t.country,
      Entrenador: t.coach,
      Estado: t.status,
      Pago: t.paymentStatus,
      Jugadoras: t.playersCount,
    })),
  );
  XLSX.utils.book_append_sheet(wb, teamsSheet, "Equipos");

  const matchesSheet = XLSX.utils.json_to_sheet(
    input.matches.map((m) => ({
      Nro: m.matchNumber,
      Fase: m.phaseName,
      Ronda: m.roundLabel,
      Cancha: m.courtName,
      Horario: m.scheduledAt ? new Date(m.scheduledAt).toLocaleString("es") : "Por definir",
      Local: m.homeName,
      Visitante: m.awayName,
      Estado: m.status,
      Sets: m.setsText,
      Ganador: m.winnerName,
    })),
  );
  XLSX.utils.book_append_sheet(wb, matchesSheet, "Partidos");

  const standingsRows = input.standingsByGroup.flatMap((g) =>
    g.rows.map((r) => ({
      Grupo: g.groupName,
      Pos: r.position,
      Equipo: r.teamName,
      PJ: r.matchesPlayed,
      PG: r.matchesWon,
      PP: r.matchesLost,
      Pts: r.matchPoints,
      SetsFavor: r.setsWon,
      SetsContra: r.setsLost,
      PtsFavor: r.pointsWon,
      PtsContra: r.pointsLost,
      Desempate: r.decidedBy ?? "-",
    })),
  );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(standingsRows), "Tablas");

  if (input.awards.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        input.awards.map((a) => ({ Premio: a.award, Jugadora: a.playerName, Equipo: a.teamName, Nota: a.note })),
      ),
      "Premios",
    );
  }

  const slug = input.tournamentName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  XLSX.writeFile(wb, `${slug || "torneo"}-respaldo.xlsx`);
}

export interface ImportedTeamEntry {
  name: string;
  club: string;
  city: string;
  country: string;
  coachName: string;
  strength: number;
}

/** Parses an uploaded Excel/CSV file of teams for bulk registration. */
export async function parseTeamsSpreadsheet(file: File): Promise<ImportedTeamEntry[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer);
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  if (!firstSheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);
  return rows
    .map((row) => {
      const pick = (...keys: string[]) => {
        for (const k of keys) {
          const found = Object.keys(row).find((rk) => rk.toLowerCase().trim() === k.toLowerCase());
          if (found && row[found] !== undefined && row[found] !== null) return String(row[found]).trim();
        }
        return "";
      };
      const name = pick("equipo", "nombre", "team", "name");
      if (!name) return null;
      const rawStrength = Number(pick("nivel", "strength", "fuerza") || "3");
      const strength = Number.isInteger(rawStrength) && rawStrength >= 1 && rawStrength <= 5 ? rawStrength : 3;
      return {
        name,
        club: pick("club"),
        city: pick("ciudad", "city"),
        country: pick("pais", "país", "country"),
        coachName: pick("entrenador", "coach", "dt"),
        strength,
      };
    })
    .filter((item): item is ImportedTeamEntry => item !== null);
}

/** Generates Level 1.5 pre-filled FIVB-inspired printable scoresheet PDF for one or more matches. */
export async function downloadPrefilledScoresheetsPdf(matches: ScoresheetMatchData[], filename = "planillas-partidos.pdf"): Promise<void> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  for (const match of matches) {
    const page = pdf.addPage([595.28, 841.89]); // A4 portrait
    const { width, height } = page.getSize();
    const dark = rgb(0.09, 0.23, 0.2);
    const muted = rgb(0.4, 0.48, 0.44);
    const line = rgb(0.78, 0.83, 0.78);

    page.drawRectangle({ x: 32, y: height - 92, width: width - 64, height: 60, color: rgb(0.95, 0.97, 0.94), borderColor: line, borderWidth: 1 });
    page.drawText("PLANILLA OFICIAL DE PARTIDO (PRE-LLENADA)", { x: 44, y: height - 52, size: 12, font: bold, color: dark });
    page.drawText(`${match.tournamentName} · ${match.category} (${match.gender})`, { x: 44, y: height - 68, size: 10, font, color: dark });
    page.drawText(`Partido #${match.matchNumber} · ${match.phaseName}${match.roundLabel ? ` · ${match.roundLabel}` : ""}`, { x: 44, y: height - 82, size: 9, font, color: muted });

    const scheduleStr = match.scheduledAt ? new Date(match.scheduledAt).toLocaleString("es") : "Por definir";
    page.drawText(`Sede: ${match.venue || "-"} (${match.city || "-"})   Cancha: ${match.courtName || "-"}   Horario: ${scheduleStr}`, {
      x: 34, y: height - 112, size: 9, font, color: dark,
    });

    // Teams & Set table
    page.drawRectangle({ x: 32, y: height - 270, width: width - 64, height: 145, borderColor: line, borderWidth: 1 });
    page.drawText(`EQUIPO A: ${match.homeTeamName}`, { x: 44, y: height - 146, size: 11, font: bold, color: dark });
    page.drawText(`EQUIPO B: ${match.awayTeamName}`, { x: width / 2 + 12, y: height - 146, size: 11, font: bold, color: dark });

    const cols = ["Set", "Hora inicio", "Hora fin", `Puntos A`, `Puntos B`, "Ganador"];
    let y = height - 172;
    cols.forEach((label, idx) => {
      page.drawText(label, { x: 44 + idx * 86, y, size: 8, font: bold, color: muted });
    });
    for (let s = 1; s <= 5; s += 1) {
      y -= 18;
      page.drawLine({ start: { x: 40, y: y + 13 }, end: { x: width - 40, y: y + 13 }, thickness: 0.5, color: line });
      page.drawText(`Set ${s}`, { x: 44, y, size: 9, font, color: dark });
    }

    // Rosters side by side
    const drawRoster = (title: string, roster: ScoresheetMatchData["homeRoster"], startX: number) => {
      let ry = height - 296;
      page.drawText(title, { x: startX, y: ry, size: 10, font: bold, color: dark });
      ry -= 14;
      const list = roster.slice(0, 14);
      if (list.length === 0) {
        page.drawText("(Plantilla sin registrar)", { x: startX, y: ry, size: 8, font, color: muted });
      }
      for (const p of list) {
        const tag = `${p.isCaptain ? " [C]" : ""}${p.isLibero ? " [L]" : ""}`;
        page.drawText(`${p.jerseyNumber ?? "-"}  ${p.fullName}${tag}`, { x: startX, y: ry, size: 8.5, font, color: dark });
        ry -= 15;
      }
    };
    drawRoster(`Plantilla A · ${match.homeTeamName}`, match.homeRoster, 36);
    drawRoster(`Plantilla B · ${match.awayTeamName}`, match.awayRoster, width / 2 + 12);

    // Signatures footer
    page.drawLine({ start: { x: 36, y: 110 }, end: { x: 190, y: 110 }, thickness: 0.8, color: dark });
    page.drawText("Capitana / Entrenador A", { x: 52, y: 96, size: 8, font, color: muted });
    page.drawLine({ start: { x: 215, y: 110 }, end: { x: 375, y: 110 }, thickness: 0.8, color: dark });
    page.drawText("Árbitro / Anotador", { x: 255, y: 96, size: 8, font, color: muted });
    page.drawLine({ start: { x: 400, y: 110 }, end: { x: 558, y: 110 }, thickness: 0.8, color: dark });
    page.drawText("Capitana / Entrenador B", { x: 416, y: 96, size: 8, font, color: muted });
  }

  const bytes = await pdf.save();
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), filename);
}

/** Generates a clean PDF report for schedule, standings, or final award certificate. */
export async function downloadReportPdf(input: {
  title: string;
  subtitle: string;
  sections: Array<{ heading: string; lines: string[] }>;
  filename: string;
}): Promise<void> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const dark = rgb(0.09, 0.23, 0.2);
  const muted = rgb(0.42, 0.5, 0.45);

  let page = pdf.addPage([595.28, 841.89]);
  let y = 795;

  page.drawText(input.title, { x: 36, y, size: 16, font: bold, color: dark });
  y -= 18;
  page.drawText(input.subtitle, { x: 36, y, size: 10, font, color: muted });
  y -= 24;

  for (const section of input.sections) {
    if (y < 90) {
      page = pdf.addPage([595.28, 841.89]);
      y = 795;
    }
    page.drawText(section.heading, { x: 36, y, size: 12, font: bold, color: dark });
    y -= 16;
    for (const line of section.lines) {
      if (y < 52) {
        page = pdf.addPage([595.28, 841.89]);
        y = 795;
      }
      page.drawText(line.slice(0, 105), { x: 40, y, size: 9, font, color: dark });
      y -= 13;
    }
    y -= 10;
  }

  const bytes = await pdf.save();
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), input.filename);
}

/** Renders a shareable PNG summary card (1080x1080) ready for WhatsApp or Instagram. */
export function downloadShareImagePng(input: {
  tournamentName: string;
  heading: string;
  lines: string[];
  primaryColor?: string;
  accentColor?: string;
  filename: string;
}): void {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const primary = input.primaryColor || "#1a4035";
  const accent = input.accentColor || "#d5f36b";

  ctx.fillStyle = "#f3f5f2";
  ctx.fillRect(0, 0, 1080, 1080);

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 1080, 230);

  ctx.fillStyle = accent;
  ctx.fillRect(64, 218, 180, 10);

  ctx.fillStyle = "#fbfcf9";
  ctx.font = "bold 46px sans-serif";
  ctx.fillText(input.tournamentName.slice(0, 34), 64, 112);

  ctx.font = "600 28px sans-serif";
  ctx.fillStyle = accent;
  ctx.fillText(input.heading.toUpperCase(), 64, 172);

  ctx.fillStyle = "#183b32";
  ctx.font = "500 28px sans-serif";
  let y = 310;
  for (const line of input.lines.slice(0, 15)) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(64, y - 34, 952, 46);
    ctx.fillStyle = "#183b32";
    ctx.fillText(line.slice(0, 58), 82, y);
    y += 50;
  }

  ctx.fillStyle = "#718178";
  ctx.font = "600 22px monospace";
  ctx.fillText("cancha. · Resultados y tablas en vivo", 64, 1028);

  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, input.filename);
  }, "image/png");
}
