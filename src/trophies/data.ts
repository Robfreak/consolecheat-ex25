// Loads the shipped trophy data from the same origin (public/data, lazy per game).
import { indexProblems, shardProblems, type DataIndex, type Game, type GameMeta, type Trophy } from "./model.ts";

export type Fetcher = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export function dataUrl(base: string, file: string): string {
  return base.replace(/\/?$/, "/") + "data/" + file;
}

export async function loadIndex(base: string, get: Fetcher): Promise<DataIndex> {
  const res = await get(dataUrl(base, "index.json"));
  if (!res.ok) throw new Error("index");
  const json = await res.json();
  const problems = indexProblems(json);
  if (problems.length) throw new Error("index: " + problems[0]);
  const index = json as DataIndex;
  return { ...index, games: index.games.map((g) => ({ ...g, origin: "shipped" as const })) };
}

export async function loadShard(base: string, meta: GameMeta, get: Fetcher): Promise<Game> {
  if (!meta.file) throw new Error("no file");
  const res = await get(dataUrl(base, meta.file));
  if (!res.ok) throw new Error("shard");
  const json = await res.json();
  const problems = shardProblems(json, meta);
  if (problems.length) throw new Error("shard: " + problems[0]);
  return { ...meta, trophies: (json as { trophies: Trophy[] }).trophies };
}
