// Turns the committed Wikidata snapshot (data-src/) into the static JSON the app ships
// (public/data/index.json and one shard per game in public/data/games/).
// Pure and offline: no network. Runs at the start of npm run build.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DATA_SCHEMA = "consolecheat-trophies-data";
export const DATA_VERSION = 1;
const GRADE_ORDER = ["platinum", "gold", "silver", "bronze"];

const norm = (s) => s.replace(/[’‘]/g, "'").trim().toLocaleLowerCase("en");

export function buildData(snapshot, crosscheck) {
  const byGame = new Map();
  for (const t of snapshot.trophies) {
    if (!t.name || t.grades.length !== 1 || t.games.length === 0 || t.platforms.length === 0) continue;
    const game = t.games[0];
    if (!byGame.has(game)) byGame.set(game, []);
    byGame.get(game).push(t);
  }
  const games = [];
  for (const [gameQid, list] of [...byGame.entries()].sort()) {
    const label = snapshot.games[gameQid] ?? {};
    const check = crosscheck.games?.[gameQid];
    const hiddenBy = new Map((check?.entries ?? []).map((e) => [norm(e.name), e.hidden]));
    const trophies = list
      .map((t) => {
        const other = hiddenBy.get(norm(t.name));
        // Both sources must agree; if they disagree the flag is unknown (null).
        const hidden = other === undefined || other === t.secret ? t.secret : null;
        return {
          id: "wd-" + t.qid,
          name: t.name.trim(),
          description: null,
          grade: t.grades[0],
          hidden,
          rarity: null,
          dlc: false,
          platform: t.platforms[0],
          source: "https://www.wikidata.org/wiki/" + t.qid,
        };
      })
      .sort((a, b) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade) || a.name.localeCompare(b.name, "en"));
    const counts = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
    for (const t of trophies) counts[t.grade]++;
    // A list counts as complete only when an independent source lists the same names.
    let complete = false;
    if (check) {
      const names = new Set(trophies.filter((t) => t.grade !== "platinum").map((t) => norm(t.name)));
      complete =
        check.entries.length === names.size &&
        check.entries.every((e) => names.has(norm(e.name))) &&
        (!check.platinumNotInList || counts.platinum === 1);
    }
    const platforms = [...new Set(trophies.map((t) => t.platform))].sort();
    games.push({
      id: "wd-" + gameQid,
      title: (label.en ?? gameQid).replace(/’/g, "'"),
      platforms,
      source: "https://www.wikidata.org/wiki/" + gameQid,
      complete,
      crosscheck: check ? crosscheck.source : null,
      counts,
      total: trophies.length,
      trophies,
    });
  }
  const index = {
    schema: DATA_SCHEMA,
    version: DATA_VERSION,
    selection: true,
    example: false,
    source: {
      name: "Wikidata",
      license: "CC0 1.0",
      url: "https://www.wikidata.org/",
      query: snapshot.query,
      retrieved: snapshot.retrieved,
    },
    totals: { games: games.length, trophies: games.reduce((n, g) => n + g.total, 0) },
    games: games.map(({ trophies, ...rest }) => ({ ...rest, file: "games/" + rest.id + ".json" })),
  };
  const shards = Object.fromEntries(
    games.map((g) => [
      g.id,
      { schema: DATA_SCHEMA, version: DATA_VERSION, game: { id: g.id, title: g.title, platforms: g.platforms, source: g.source }, trophies: g.trophies },
    ]),
  );
  return { index, shards };
}

export function readInputs(root) {
  const snapshot = JSON.parse(readFileSync(new URL("data-src/wikidata-trophies.json", root), "utf8"));
  const crosscheck = JSON.parse(readFileSync(new URL("data-src/crosscheck-bg3wiki.json", root), "utf8"));
  return { snapshot, crosscheck };
}

export function serialize(value) {
  return JSON.stringify(value) + "\n";
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  const root = new URL("../", import.meta.url);
  const { snapshot, crosscheck } = readInputs(root);
  const { index, shards } = buildData(snapshot, crosscheck);
  const out = fileURLToPath(new URL("public/data/", root));
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out + "games", { recursive: true });
  writeFileSync(out + "index.json", serialize(index));
  for (const [id, shard] of Object.entries(shards)) writeFileSync(out + "games/" + id + ".json", serialize(shard));
  console.log("trophy data: " + index.totals.games + " games, " + index.totals.trophies + " trophies (Wikidata, CC0)");
}
