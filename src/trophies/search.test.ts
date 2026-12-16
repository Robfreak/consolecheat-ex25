import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_FILTERS,
  countGrades,
  gameProgress,
  normalize,
  pageSlice,
  rarityBucket,
  search,
  type Game,
  type Trophy,
} from "./model.ts";

function trophy(id: string, name: string, extra: Partial<Trophy> = {}): Trophy {
  return { id, name, description: null, grade: "bronze", hidden: false, rarity: null, dlc: false, platform: "PS5", source: null, ...extra };
}

function game(id: string, title: string, trophies: Trophy[], platforms: Game["platforms"] = ["PS5"]): Game {
  return { id, title, platforms, source: null, complete: true, crosscheck: null, counts: countGrades(trophies), total: trophies.length, file: null, origin: "shipped", trophies };
}

const games = [
  game("g1", "Pokémon Café Mix", [trophy("a", "Crème brûlée", { grade: "gold" }), trophy("b", "Straße frei", { rarity: 4.2 })]),
  game("g2", "Baldur's Gate 3", [
    trophy("c", "Critical Hit", { grade: "gold" }),
    trophy("d", "Secret Ending", { hidden: true, grade: "silver" }),
    trophy("e", "Unclear One", { hidden: null }),
    trophy("p", "Pride", { grade: "platinum" }),
    trophy("x", "Expansion", { dlc: true, rarity: 60 }),
  ]),
  game("g3", "Old Game", [trophy("f", "Vintage", { platform: "PS3" })], ["PS3"]),
];

test("normalize removes diacritics, folds ß and quotes", () => {
  assert.equal(normalize("  Crème  Brûlée "), "creme brulee");
  assert.equal(normalize("Straße"), "strasse");
  assert.equal(normalize("Baldur’s"), "baldur's");
  assert.equal(normalize("ÉCLAIR"), "eclair");
});

test("search is diacritic-insensitive and covers games and trophies", () => {
  const r = search(games, "creme", DEFAULT_FILTERS);
  assert.deepEqual(r.trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["a"]);
  assert.deepEqual(search(games, "pokemon cafe", DEFAULT_FILTERS).games.map((h) => h.game.id), ["g1"]);
  assert.deepEqual(search(games, "strasse", DEFAULT_FILTERS).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["b"]);
  assert.equal(search(games, "", DEFAULT_FILTERS).games.length, 3, "empty query lists every game");
  assert.equal(search(games, "", DEFAULT_FILTERS).trophies.length, 0);
  assert.equal(search(games, "zzz", DEFAULT_FILTERS).games.length, 0);
});

test("hidden or unclear trophies do not match by name until revealed", () => {
  assert.equal(search(games, "secret ending", DEFAULT_FILTERS).trophies.length, 0);
  assert.equal(search(games, "unclear", DEFAULT_FILTERS).trophies.length, 0);
  assert.equal(search(games, "secret ending", DEFAULT_FILTERS, new Set(["d"])).trophies.length, 1);
});

test("filters: platform, grade, hidden, DLC and rarity with unknown", () => {
  const f = DEFAULT_FILTERS;
  assert.deepEqual(search(games, "", { ...f, platforms: ["PS3"] }).games.map((h) => h.game.id), ["g3"]);
  assert.deepEqual(search(games, "", { ...f, grade: "platinum" }).games.map((h) => h.game.id), ["g2"]);
  assert.deepEqual(search(games, "baldur", { ...f, hidden: "hidden" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["d"]);
  assert.deepEqual(search(games, "baldur", { ...f, hidden: "unknown" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["e"]);
  assert.deepEqual(search(games, "baldur", { ...f, dlc: "dlc" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["x"]);
  assert.deepEqual(search(games, "baldur", { ...f, rarity: "common" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["x"]);
  assert.deepEqual(search(games, "cafe", { ...f, rarity: "rare" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id), ["b"]);
  const unknown = search(games, "baldur", { ...f, rarity: "unknown" }).trophies.map((h) => h.kind === "trophy" && h.trophy.id);
  assert.deepEqual(unknown, ["c", "d", "e", "p"], "trophies without a sourced rarity are listed as unknown");
  assert.equal(rarityBucket(null), "unknown");
  assert.equal(rarityBucket(9.99), "rare");
  assert.equal(rarityBucket(10), "uncommon");
  assert.equal(rarityBucket(50), "common");
});

test("progress per game with platinum indicator", () => {
  const g2 = games[1];
  assert.deepEqual(gameProgress(g2, new Set(["c"])), { earned: 1, total: 5, percent: 20, platinum: false });
  assert.equal(gameProgress(g2, new Set(["p"])).platinum, true);
  const g3 = games[2];
  assert.equal(gameProgress(g3, new Set(["f"])).platinum, true, "without a platinum trophy, 100 % counts");
  assert.equal(gameProgress(game("e", "Empty", []), new Set()).percent, 0);
});

test("results are paged so long lists stay fast", () => {
  const items = Array.from({ length: 120 }, (_, i) => i);
  assert.deepEqual(pageSlice(items, 1), { shown: items.slice(0, 50), more: true });
  assert.equal(pageSlice(items, 3).more, false);
  assert.equal(pageSlice(items, 3).shown.length, 120);
});
