import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { buildData, readInputs, serialize } from "../../scripts/build-data.mjs";
import { GRADES, indexProblems, shardProblems, trophyProblems, type DataIndex, type Trophy } from "./model.ts";

const root = new URL("../../", import.meta.url);
const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const index = read("public/data/index.json") as DataIndex;
const shards = index.games.map((g) => ({ meta: g, shard: read("public/data/" + g.file) as { trophies: Trophy[]; game: { id: string } } }));
const all = shards.flatMap((s) => s.shard.trophies);

test("the shipped index and every shard pass the schema", () => {
  assert.deepEqual(indexProblems(index), []);
  for (const { meta, shard } of shards) assert.deepEqual(shardProblems(shard, meta), [], meta.id);
  const files = readdirSync(new URL("public/data/games/", root)).sort();
  assert.deepEqual(files, index.games.map((g) => g.file.slice(6)).sort(), "no stray shard files");
});

test("no empty names, only valid grades, unique ids everywhere", () => {
  assert.ok(all.length > 0);
  const ids = new Set<string>();
  for (const t of all) {
    assert.deepEqual(trophyProblems(t), [], t.id);
    assert.ok(t.name.trim().length > 0);
    assert.ok((GRADES as readonly string[]).includes(t.grade));
    assert.equal(ids.has(t.id), false, "duplicate " + t.id);
    ids.add(t.id);
  }
  const gameIds = new Set(index.games.map((g) => g.id));
  assert.equal(gameIds.size, index.games.length);
  for (const id of gameIds) assert.equal(ids.has(id), false);
  assert.equal(index.totals.trophies, all.length);
  assert.equal(index.totals.games, index.games.length);
});

test("the data is labelled as a selection with a cited source, never as complete or estimated", () => {
  assert.equal(index.selection, true);
  assert.equal(index.example, false, "real, sourced data, not example data");
  assert.equal(index.source.name, "Wikidata");
  assert.equal(index.source.license, "CC0 1.0");
  assert.match(index.source.retrieved, /^\d{4}-\d{2}-\d{2}$/);
  for (const g of index.games) assert.match(g.source ?? "", /^https:\/\/www\.wikidata\.org\/wiki\/Q\d+$/);
  for (const t of all) {
    assert.match(t.source ?? "", /^https:\/\/www\.wikidata\.org\/wiki\/Q\d+$/, "every trophy cites its Wikidata item");
    assert.equal(t.rarity, null, "no rarity without a cited source");
    assert.equal(t.description, null, "no description without a freely usable source");
  }
});

test("Baldur's Gate 3 is complete after the cross-check; GTA IV is marked partial", () => {
  const bg3 = index.games.find((g) => g.title === "Baldur's Gate 3");
  assert.ok(bg3);
  assert.equal(bg3.complete, true);
  assert.deepEqual(bg3.counts, { platinum: 1, gold: 2, silver: 4, bronze: 48 });
  assert.equal(bg3.total, 55);
  assert.deepEqual(bg3.platforms, ["PS5"]);
  const gta = index.games.find((g) => g.title === "Grand Theft Auto IV");
  assert.ok(gta);
  assert.equal(gta.complete, false);
  assert.equal(gta.total, 1);
  const bg3Trophies = shards.find((s) => s.meta.id === bg3.id)!.shard.trophies;
  const unknown = bg3Trophies.filter((t) => t.hidden === null).length;
  assert.equal(unknown, 9, "flags where Wikidata and bg3.wiki disagree stay unknown");
  assert.ok(bg3Trophies.filter((t) => t.hidden === true).length > 0);
});

test("public/data is exactly what scripts/build-data.mjs makes from the committed snapshot", () => {
  const { snapshot, crosscheck } = readInputs(root);
  const { index: built, shards: builtShards } = buildData(snapshot, crosscheck);
  assert.equal(readFileSync(new URL("public/data/index.json", root), "utf8"), serialize(built));
  for (const [id, shard] of Object.entries(builtShards)) {
    assert.equal(readFileSync(new URL("public/data/games/" + id + ".json", root), "utf8"), serialize(shard), id);
  }
  assert.equal(snapshot.license, "CC0 1.0");
});

test("a broken shard is rejected (empty name, bad grade, duplicate id, wrong count)", () => {
  const meta = shards[0].meta;
  const good = shards[0].shard;
  const t0 = good.trophies[0];
  assert.ok(shardProblems({ ...good, trophies: [{ ...t0, name: " " }, ...good.trophies.slice(1)] }, meta).some((p) => p.endsWith(".name")));
  assert.ok(shardProblems({ ...good, trophies: [{ ...t0, grade: "copper" }, ...good.trophies.slice(1)] }, meta).some((p) => p.endsWith(".grade")));
  assert.ok(shardProblems({ ...good, trophies: [t0, t0, ...good.trophies.slice(2)] }, meta).some((p) => p.includes("duplicate")));
  assert.ok(shardProblems({ ...good, trophies: good.trophies.slice(1) }, meta).includes("total"));
  assert.ok(shardProblems({ ...good, trophies: [{ ...t0, rarity: 140 }] }).some((p) => p.endsWith(".rarity")));
  assert.ok(indexProblems({ ...index, selection: false }).length > 0);
});
