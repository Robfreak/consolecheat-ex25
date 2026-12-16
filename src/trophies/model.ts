// Data model and pure search/filter helpers for the trophy database.

export const GRADES = ["platinum", "gold", "silver", "bronze"] as const;
export type Grade = (typeof GRADES)[number];
export const PLATFORMS = ["PS3", "PS4", "PS5", "Vita"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const DATA_SCHEMA = "consolecheat-trophies-data";
export const DATA_VERSION = 1;

export type Trophy = {
  id: string;
  name: string;
  /** Null when the source has no freely usable description. */
  description: string | null;
  grade: Grade;
  /** true = hidden/secret, false = visible, null = unknown (sources disagree or none). */
  hidden: boolean | null;
  /** Percent of players, only with a cited source. Null = unknown, never estimated. */
  rarity: number | null;
  dlc: boolean;
  platform: Platform;
  source: string | null;
};

export type GameMeta = {
  id: string;
  title: string;
  platforms: Platform[];
  source: string | null;
  complete: boolean;
  crosscheck: string | null;
  counts: Record<Grade, number>;
  total: number;
  file: string | null;
  /** "shipped" (Wikidata selection) or "import" (the user's own list). */
  origin: "shipped" | "import";
};

export type Game = GameMeta & { trophies: Trophy[] };

export type DataIndex = {
  schema: string;
  version: number;
  selection: true;
  example: boolean;
  source: { name: string; license: string; url: string; query: string; retrieved: string };
  totals: { games: number; trophies: number };
  games: GameMeta[];
};

export const NAME_MAX = 200;
export const DESCRIPTION_MAX = 1000;

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isGrade(value: unknown): value is Grade {
  return typeof value === "string" && (GRADES as readonly string[]).includes(value);
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === "string" && (PLATFORMS as readonly string[]).includes(value);
}

export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  return /^https?:\/\/[^\s<>"']+$/i.test(value);
}

export function emptyCounts(): Record<Grade, number> {
  return { platinum: 0, gold: 0, silver: 0, bronze: 0 };
}

export function countGrades(trophies: readonly Trophy[]): Record<Grade, number> {
  const counts = emptyCounts();
  for (const t of trophies) counts[t.grade]++;
  return counts;
}

/** Problems with one trophy record; an empty list means valid. */
export function trophyProblems(t: unknown): string[] {
  if (!plain(t)) return ["not an object"];
  const out: string[] = [];
  if (typeof t.id !== "string" || !t.id.trim()) out.push("id");
  if (typeof t.name !== "string" || !t.name.trim() || t.name.length > NAME_MAX) out.push("name");
  if (!(t.description === null || (typeof t.description === "string" && t.description.length <= DESCRIPTION_MAX))) out.push("description");
  if (!isGrade(t.grade)) out.push("grade");
  if (!(t.hidden === null || typeof t.hidden === "boolean")) out.push("hidden");
  if (!(t.rarity === null || (typeof t.rarity === "number" && Number.isFinite(t.rarity) && t.rarity >= 0 && t.rarity <= 100))) out.push("rarity");
  if (typeof t.dlc !== "boolean") out.push("dlc");
  if (!isPlatform(t.platform)) out.push("platform");
  if (!(t.source === null || isHttpUrl(t.source))) out.push("source");
  return out;
}

/** Validates the shipped index; returns the problems (empty = ok). */
export function indexProblems(value: unknown): string[] {
  if (!plain(value)) return ["index is not an object"];
  const out: string[] = [];
  if (value.schema !== DATA_SCHEMA) out.push("schema");
  if (value.version !== DATA_VERSION) out.push("version");
  if (value.selection !== true) out.push("selection must be true");
  if (!Array.isArray(value.games)) return [...out, "games"];
  const ids = new Set<string>();
  value.games.forEach((g: unknown, i: number) => {
    if (!plain(g)) return out.push("games[" + i + "]");
    if (typeof g.id !== "string" || !g.id || ids.has(g.id)) out.push("games[" + i + "].id");
    else ids.add(g.id);
    if (typeof g.title !== "string" || !g.title.trim()) out.push("games[" + i + "].title");
    if (!Array.isArray(g.platforms) || !g.platforms.length || !g.platforms.every(isPlatform)) out.push("games[" + i + "].platforms");
    if (!isHttpUrl(g.source)) out.push("games[" + i + "].source");
    if (typeof g.file !== "string" || !/^games\/[A-Za-z0-9-]+\.json$/.test(g.file)) out.push("games[" + i + "].file");
    if (typeof g.complete !== "boolean") out.push("games[" + i + "].complete");
  });
  return out;
}

/** Validates one game shard against its index entry. */
export function shardProblems(value: unknown, meta?: Pick<GameMeta, "id" | "total" | "counts">): string[] {
  if (!plain(value)) return ["shard is not an object"];
  const out: string[] = [];
  if (value.schema !== DATA_SCHEMA || value.version !== DATA_VERSION) out.push("schema/version");
  if (!plain(value.game) || typeof value.game.id !== "string") out.push("game");
  else if (meta && value.game.id !== meta.id) out.push("game.id");
  if (!Array.isArray(value.trophies)) return [...out, "trophies"];
  const ids = new Set<string>();
  value.trophies.forEach((t: unknown, i: number) => {
    for (const p of trophyProblems(t)) out.push("trophies[" + i + "]." + p);
    if (plain(t) && typeof t.id === "string") {
      if (ids.has(t.id)) out.push("trophies[" + i + "].id duplicate");
      ids.add(t.id);
    }
  });
  if (meta && value.trophies.length !== meta.total) out.push("total");
  if (meta && !out.length) {
    const counts = countGrades(value.trophies as Trophy[]);
    for (const g of GRADES) if (counts[g] !== meta.counts[g]) out.push("counts." + g);
    if (counts.platinum > 1) out.push("more than one platinum");
  }
  return out;
}

/** Lower case, no diacritics (é → e, ü → u), ß → ss, typographic quotes unified, spaces collapsed. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[’‘´\x60]/g, "'")
    .toLocaleLowerCase("en")
    .replace(/\s+/g, " ")
    .trim();
}

export type HiddenFilter = "all" | "hidden" | "visible" | "unknown";
export type DlcFilter = "all" | "base" | "dlc";
export type RarityFilter = "all" | "rare" | "uncommon" | "common" | "unknown";
export type GradeTab = "all" | Grade;
export const GRADE_TABS: readonly GradeTab[] = ["all", ...GRADES];

export type Filters = {
  platforms: Platform[];
  grade: GradeTab;
  hidden: HiddenFilter;
  dlc: DlcFilter;
  rarity: RarityFilter;
};

export const DEFAULT_FILTERS: Filters = { platforms: [], grade: "all", hidden: "all", dlc: "all", rarity: "all" };

/** rare < 10 %, uncommon 10–50 %, common ≥ 50 %, unknown = no sourced value. */
export function rarityBucket(rarity: number | null): Exclude<RarityFilter, "all"> {
  if (rarity === null) return "unknown";
  if (rarity < 10) return "rare";
  if (rarity < 50) return "uncommon";
  return "common";
}

export function trophyMatches(t: Trophy, f: Filters): boolean {
  if (f.platforms.length && !f.platforms.includes(t.platform)) return false;
  if (f.grade !== "all" && t.grade !== f.grade) return false;
  if (f.hidden === "hidden" && t.hidden !== true) return false;
  if (f.hidden === "visible" && t.hidden !== false) return false;
  if (f.hidden === "unknown" && t.hidden !== null) return false;
  if (f.dlc === "base" && t.dlc) return false;
  if (f.dlc === "dlc" && !t.dlc) return false;
  if (f.rarity !== "all" && rarityBucket(t.rarity) !== f.rarity) return false;
  return true;
}

export function filtersActive(f: Filters): boolean {
  return f.platforms.length > 0 || f.grade !== "all" || f.hidden !== "all" || f.dlc !== "all" || f.rarity !== "all";
}

export type Hit =
  | { kind: "game"; game: GameMeta; matching: number }
  | { kind: "trophy"; game: GameMeta; trophy: Trophy };

/**
 * Search games and trophies. Every word of the query must appear (diacritic-insensitive)
 * in the game title, or in the trophy name/description/game title. Hidden trophies whose
 * text has not been revealed match only through the game title, so a search does not spoil them.
 */
export function search(
  games: readonly Game[],
  query: string,
  filters: Filters,
  revealed: ReadonlySet<string> = new Set(),
): { games: Hit[]; trophies: Hit[] } {
  const words = normalize(query).split(" ").filter(Boolean);
  const outGames: Hit[] = [];
  const outTrophies: Hit[] = [];
  for (const game of games) {
    const title = normalize(game.title);
    const titleHit = words.every((w) => title.includes(w));
    let matching = 0;
    for (const t of game.trophies) {
      if (!trophyMatches(t, filters)) continue;
      matching++;
      if (!words.length) continue;
      const secret = t.hidden !== false && !revealed.has(t.id);
      const hay = secret ? title : title + " " + normalize(t.name) + " " + normalize(t.description ?? "");
      if (words.every((w) => hay.includes(w))) outTrophies.push({ kind: "trophy", game, trophy: t });
    }
    const platformOk = !filters.platforms.length || game.platforms.some((p) => filters.platforms.includes(p));
    if (titleHit && platformOk && (matching > 0 || (!filtersActive(filters) && game.trophies.length === 0))) {
      outGames.push({ kind: "game", game, matching });
    }
  }
  outGames.sort((a, b) => a.game.title.localeCompare(b.game.title, "de"));
  return { games: outGames, trophies: words.length ? outTrophies : [] };
}

export type Progress = { earned: number; total: number; percent: number; platinum: boolean };

/** Per-game progress. Platinum shows when the platinum trophy is ticked or, without one, every trophy is. */
export function gameProgress(game: Pick<Game, "trophies">, earned: ReadonlySet<string>): Progress {
  const total = game.trophies.length;
  const done = game.trophies.filter((t) => earned.has(t.id)).length;
  const plat = game.trophies.find((t) => t.grade === "platinum");
  return {
    earned: done,
    total,
    percent: total ? Math.floor((done / total) * 100) : 0,
    platinum: plat ? earned.has(plat.id) : total > 0 && done === total,
  };
}

export function pageSlice<T>(items: readonly T[], pages: number, size = 50): { shown: T[]; more: boolean } {
  const n = Math.max(1, pages) * size;
  return { shown: items.slice(0, n), more: items.length > n };
}
