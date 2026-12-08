import es from "./es.json";

const dictionaries = { es } as const;
export type Locale = keyof typeof dictionaries;

let currentLocale: Locale = "es";

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function t(path: string, fallback?: string): string {
  const parts = path.split(".");
  let cursor: unknown = dictionaries[currentLocale];
  for (const part of parts) {
    if (cursor && typeof cursor === "object" && part in cursor) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return fallback ?? path;
    }
  }
  return typeof cursor === "string" ? cursor : fallback ?? path;
}
