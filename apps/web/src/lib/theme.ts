export interface TournamentTheme {
  displayName?: string;
  primaryColor?: string;
  accentColor?: string;
  logoUrl?: string;
  coverUrl?: string;
  welcomeText?: string;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 21;
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Returns readable foreground color (#ffffff or #183b32) for any chosen background color. */
export function accessibleTextColor(bgHex: string): string {
  const whiteRatio = contrastRatio(bgHex, "#ffffff");
  const darkRatio = contrastRatio(bgHex, "#183b32");
  return whiteRatio >= darkRatio ? "#ffffff" : "#183b32";
}

export function getTournamentThemeVars(theme?: TournamentTheme | null): Record<string, string> {
  const primary = theme?.primaryColor && hexToRgb(theme.primaryColor) ? theme.primaryColor : "#1a4035";
  const accent = theme?.accentColor && hexToRgb(theme.accentColor) ? theme.accentColor : "#87a820";
  return {
    "--brand-primary": primary,
    "--brand-primary-fg": accessibleTextColor(primary),
    "--brand-accent": accent,
    "--brand-accent-fg": accessibleTextColor(accent),
  };
}
