// Read-only view of the Spiele-Merkliste (consolecheat-ex6). Same origin
// (robfreak.github.io), so its localStorage key is readable here. This module only
// ever calls getItem on that key; nothing in this tool writes it.
import { normalize, type GameMeta } from "./model.ts";

export const MERKLISTE_KEY = "consolecheat-ex6-merkliste-v1";
export const MERKLISTE_SCHEMA = "consolecheat-ex6-merkliste";
export const MERKLISTE_VERSION = 1;
const LISTS = ["backlog", "playing", "completed", "wishlist"] as const;

export type MerklisteError = "missing" | "blocked" | "json" | "schema" | "version" | "shape";
export type MerklisteEntry = { name: string; list: (typeof LISTS)[number] };
export type MerklisteResult = { ok: true; entries: MerklisteEntry[] } | { ok: false; error: MerklisteError };

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMerkliste(raw: string | null): MerklisteResult {
  if (raw === null) return { ok: false, error: "missing" };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "json" };
  }
  if (!plain(data)) return { ok: false, error: "shape" };
  if (data.schema !== MERKLISTE_SCHEMA) return { ok: false, error: "schema" };
  if (data.version !== MERKLISTE_VERSION) return { ok: false, error: "version" };
  if (!plain(data.lists)) return { ok: false, error: "shape" };
  const entries: MerklisteEntry[] = [];
  const seen = new Set<string>();
  for (const list of LISTS) {
    const rows = data.lists[list];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!plain(row) || typeof row.name !== "string") continue;
      const name = row.name.replace(/\s+/g, " ").trim().slice(0, 200);
      const key = titleKey(name);
      if (!name || seen.has(key)) continue;
      seen.add(key);
      entries.push({ name, list });
      if (entries.length >= 2000) return { ok: true, entries };
    }
  }
  return { ok: true, entries };
}

/** Calls getItem on the Merkliste key and nothing else. */
export function readMerkliste(storage: Pick<Storage, "getItem"> | null): MerklisteResult {
  if (!storage) return { ok: false, error: "blocked" };
  let raw: string | null;
  try {
    raw = storage.getItem(MERKLISTE_KEY);
  } catch {
    return { ok: false, error: "blocked" };
  }
  return parseMerkliste(raw);
}

/** Loose title key: no diacritics, punctuation or edition suffixes like ™ or ®. */
export function titleKey(title: string): string {
  return normalize(title.replace(/[™®©]/g, "")).replace(/[^a-z0-9]+/g, " ").trim();
}

/** For each Merkliste entry, the game with trophy data (same title key), or null. */
export function matchMerkliste(entries: readonly MerklisteEntry[], games: readonly GameMeta[]): { entry: MerklisteEntry; game: GameMeta | null }[] {
  const byKey = new Map<string, GameMeta>();
  for (const g of games) if (!byKey.has(titleKey(g.title))) byKey.set(titleKey(g.title), g);
  return entries.map((entry) => ({ entry, game: byKey.get(titleKey(entry.name)) ?? null }));
}
