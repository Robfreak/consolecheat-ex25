// Own localStorage key for progress, revealed hidden trophies and imported lists.
import { countGrades, isPlatform, trophyProblems, type Game, type Trophy } from "./model.ts";

export const STORE_KEY = "consolecheat-trophies-v1";
export const STORE_SCHEMA = "consolecheat-trophies";
export const STORE_VERSION = 1;
export const LANG_KEY = "consolecheat-lang";
export const THEME_KEY = "consolecheat-theme";
export const MAX_IDS = 50000;
const ID_RE = /^[A-Za-z0-9-]{1,80}$/;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type StoreState = {
  earned: string[];
  revealed: string[];
  imported: Game[];
  merkliste: boolean;
};

export type LoadStatus = "ok" | "empty" | "corrupt" | "blocked";

export function emptyState(): StoreState {
  return { earned: [], revealed: [], imported: [], merkliste: true };
}

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ids(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out = [...new Set(value.filter((v): v is string => typeof v === "string" && ID_RE.test(v)))];
  return out.slice(0, MAX_IDS);
}

function importedGames(value: unknown): Game[] | null {
  if (!Array.isArray(value)) return null;
  const out: Game[] = [];
  for (const g of value) {
    if (!plain(g) || typeof g.id !== "string" || !g.id.startsWith("u-") || typeof g.title !== "string" || !g.title.trim()) return null;
    if (!Array.isArray(g.trophies) || !g.trophies.length) return null;
    if (g.trophies.some((t) => trophyProblems(t).length)) return null;
    const trophies = g.trophies as Trophy[];
    const platforms = [...new Set(trophies.map((t) => t.platform))].filter(isPlatform).sort();
    out.push({
      id: g.id,
      title: g.title,
      platforms,
      source: typeof g.source === "string" ? g.source : null,
      complete: false,
      crosscheck: null,
      counts: countGrades(trophies),
      total: trophies.length,
      file: null,
      origin: "import",
      trophies,
    });
  }
  return out;
}

/** Parses a stored or exported state. Strict on schema and version. */
export function parseState(raw: string): StoreState | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!plain(data) || data.schema !== STORE_SCHEMA || data.version !== STORE_VERSION) return null;
  const earned = ids(data.earned);
  const revealed = ids(data.revealed);
  const imported = importedGames(data.imported ?? []);
  if (!earned || !revealed || !imported) return null;
  return { earned, revealed, imported, merkliste: data.merkliste !== false };
}

export function serializeState(state: StoreState): string {
  return JSON.stringify({
    schema: STORE_SCHEMA,
    version: STORE_VERSION,
    earned: state.earned,
    revealed: state.revealed,
    imported: state.imported.map(({ id, title, source, trophies }) => ({ id, title, source, trophies })),
    merkliste: state.merkliste,
  });
}

/** Reads the own key. A broken or foreign value falls back to an empty state and is reported as corrupt. */
export function loadState(storage: Pick<Storage, "getItem"> | null): { state: StoreState; status: LoadStatus } {
  if (!storage) return { state: emptyState(), status: "blocked" };
  let raw: string | null;
  try {
    raw = storage.getItem(STORE_KEY);
  } catch {
    return { state: emptyState(), status: "blocked" };
  }
  if (raw === null) return { state: emptyState(), status: "empty" };
  const state = parseState(raw);
  return state ? { state, status: "ok" } : { state: emptyState(), status: "corrupt" };
}

export function saveState(storage: Pick<Storage, "setItem"> | null, state: StoreState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORE_KEY, serializeState(state));
    return true;
  } catch {
    return false;
  }
}

/** Removes only consolecheat-trophies-v1. */
export function resetStore(storage: Pick<Storage, "removeItem">): boolean {
  try {
    storage.removeItem(STORE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function toggle(list: readonly string[], id: string, on?: boolean): string[] {
  const has = list.includes(id);
  const want = on ?? !has;
  if (want === has) return [...list];
  return want ? [...list, id] : list.filter((x) => x !== id);
}
