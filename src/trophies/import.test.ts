import assert from "node:assert/strict";
import test from "node:test";
import { IMPORT_MAX_BYTES, parseImport, parseJsonLines, splitCsv, stableId } from "./importer.ts";

const csv = [
  "game,platform,name,grade,description,hidden,rarity,dlc,source",
  'Mein Spiel,PS5,Erste Schritte,Bronze,"Tutorial, abgeschlossen",nein,,nein,',
  "Mein Spiel,PS5,Alles,Platin,,,12.5,,https://example.invalid/x",
  "Mein Spiel,PS4,Erste Schritte,silber,,ja,,ja,",
].join("\n");

test("CSV imports with German grades, optional fields and stable ids", () => {
  const r = parseImport(csv, "liste.csv");
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.games.length, 1);
  assert.equal(r.trophies, 3);
  const g = r.games[0];
  assert.equal(g.origin, "import");
  assert.deepEqual(g.platforms, ["PS4", "PS5"]);
  assert.deepEqual(g.counts, { platinum: 1, gold: 0, silver: 1, bronze: 1 });
  assert.equal(g.trophies[0].description, "Tutorial, abgeschlossen");
  assert.equal(g.trophies[0].hidden, false);
  assert.equal(g.trophies[1].hidden, null, "empty hidden stays unknown");
  assert.equal(g.trophies[1].rarity, 12.5);
  assert.equal(g.trophies[0].rarity, null, "no rarity without a value");
  assert.equal(g.trophies[2].dlc, true);
  const again = parseImport(csv, "liste.csv");
  assert.ok(again.ok);
  assert.deepEqual(again.games[0].trophies.map((t) => t.id), g.trophies.map((t) => t.id));
  assert.match(g.id, /^u-[0-9a-z]+$/);
  assert.equal(stableId("x"), stableId("x"));
  const semi = parseImport("game;platform;name;grade\nA;PS3;B;Gold\n", "x.csv");
  assert.ok(semi.ok);
});

test("CSV errors name the line", () => {
  const bad = [
    "game,platform,name,grade,rarity",
    "Spiel,PS5,Gut,Bronze,",
    "Spiel,PS6,Falsche Plattform,Bronze,",
    "Spiel,PS5,,Gold,",
    'Spiel,PS5,"Zwei',
    'Zeilen",Kupfer,',
    "Spiel,PS5,Selten,Gold,140",
    "Spiel,PS5,Gut,Silber,",
  ].join("\n");
  const r = parseImport(bad, "x.csv");
  assert.equal(r.ok, false);
  if (r.ok) return;
  const byLine = r.issues.map((i) => i.line + ":" + i.code);
  assert.deepEqual(byLine, ["3:platform", "4:name", "5:grade", "7:rarity", "8:duplicate"]);
  const header = parseImport("game,name\nA,B", "x.csv");
  assert.ok(!header.ok && header.issues[0].code === "header" && header.issues[0].line === 1);
  const quote = parseImport('game,platform,name,grade\n"open,PS5,x,Gold', "x.csv");
  assert.ok(!quote.ok && quote.issues[0].code === "quote" && quote.issues[0].line === 2);
  const cols = parseImport("game,platform,name,grade\nA,PS5,B,Gold,extra", "x.csv");
  assert.ok(!cols.ok && cols.issues[0].code === "columns");
  assert.ok(splitCsv("a,b\r\nc,d", ",").ok);
});

test("JSON import with documented schema and line numbers", () => {
  const json = JSON.stringify(
    {
      schema: "consolecheat-trophies-import",
      version: 1,
      games: [{ title: "Spiel", source: "https://example.invalid", trophies: [{ name: "A", grade: "gold", platform: "Vita" }, { name: "B", grade: "zinn", platform: "PS4" }] }],
    },
    null,
    2,
  );
  const r = parseImport(json, "x.json");
  assert.ok(!r.ok);
  if (!r.ok) {
    assert.equal(r.issues[0].code, "grade");
    const line = json.split("\n").findIndex((l) => l.includes('"B"')) + 1;
    assert.ok(r.issues[0].line !== null && Math.abs(r.issues[0].line - line) <= 1, "line " + r.issues[0].line + " near " + line);
  }
  const ok = parseImport(json.replace("zinn", "bronze"));
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.games[0].source, "https://example.invalid");
  const arr = parseImport('[{"title":"X","platform":"PS3","trophies":[{"name":"Y","grade":"Bronze"}]}]');
  assert.ok(arr.ok, "a plain array of games with a game-level platform works");
  const broken = parseImport('{\n "schema": "consolecheat-trophies-import",\n "version": 1,\n "games": [,]\n}');
  assert.ok(!broken.ok && broken.issues[0].code === "json" && broken.issues[0].line === 4);
  const wrong = parseImport('{"schema":"other","version":1,"games":[]}');
  assert.ok(!wrong.ok && wrong.issues[0].code === "format");
  const p = parseJsonLines('{"a": [1, {"b": "\\u00fc"}]}');
  assert.ok(p.ok && JSON.stringify(p.value) === '{"a":[1,{"b":"ü"}]}');
});

test("limits: 5 MB, empty input, too many games, bad source URL, two platinums", () => {
  const big = parseImport("x", "a.csv", IMPORT_MAX_BYTES + 1);
  assert.ok(!big.ok && big.issues[0].code === "size");
  const realBig = parseImport("game,platform,name,grade\n" + "a".repeat(IMPORT_MAX_BYTES), "a.csv");
  assert.ok(!realBig.ok && realBig.issues[0].code === "size");
  assert.ok(!parseImport("   ").ok);
  assert.ok(!parseImport("game,platform,name,grade\n", "a.csv").ok);
  const many = ["game,platform,name,grade", ...Array.from({ length: 1001 }, (_, i) => "Spiel " + i + ",PS5,T,Bronze")].join("\n");
  const tooMany = parseImport(many, "a.csv");
  assert.ok(!tooMany.ok && tooMany.issues.some((i) => i.code === "tooManyGames"));
  const js = parseImport("game,platform,name,grade,source\nA,PS5,B,Gold,javascript:alert(1)", "a.csv");
  assert.ok(!js.ok && js.issues[0].code === "source");
  const plat = parseImport("game,platform,name,grade\nA,PS5,B,Platin\nA,PS5,C,Platin", "a.csv");
  assert.ok(!plat.ok);
});
