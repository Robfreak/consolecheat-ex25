import assert from "node:assert/strict";
import test from "node:test";
import {
  STORE_KEY,
  emptyState,
  loadState,
  parseState,
  resetStore,
  saveState,
  serializeState,
  toggle,
  type StoreState,
} from "./storage.ts";
import { countGrades, type Game } from "./model.ts";

class Mem {
  data = new Map<string, string>();
  calls: string[] = [];
  getItem(k: string) {
    this.calls.push("get:" + k);
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.calls.push("set:" + k);
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.calls.push("remove:" + k);
    this.data.delete(k);
  }
}

const imported: Game = {
  id: "u-abc",
  title: "Mein Spiel",
  platforms: ["PS4"],
  source: null,
  complete: false,
  crosscheck: null,
  counts: countGrades([]),
  total: 1,
  file: null,
  origin: "import",
  trophies: [{ id: "u-t1", name: "Erste", description: null, grade: "bronze", hidden: null, rarity: null, dlc: false, platform: "PS4", source: null }],
};

test("progress round-trips through the own key with schema and version", () => {
  const s = new Mem();
  const state: StoreState = { earned: ["wd-Q1", "u-t1"], revealed: ["wd-Q2"], imported: [imported], merkliste: false };
  assert.equal(saveState(s, state), true);
  const raw = JSON.parse(s.data.get(STORE_KEY)!);
  assert.equal(raw.schema, "consolecheat-trophies");
  assert.equal(raw.version, 1);
  const back = loadState(s);
  assert.equal(back.status, "ok");
  assert.deepEqual(back.state.earned, state.earned);
  assert.deepEqual(back.state.revealed, ["wd-Q2"], "reveal state is stored per trophy");
  assert.equal(back.state.imported[0].title, "Mein Spiel");
  assert.equal(back.state.imported[0].counts.bronze, 1);
  assert.equal(back.state.merkliste, false);
  assert.deepEqual([...s.data.keys()], [STORE_KEY]);
});

test("corrupt, foreign or newer data falls back to empty without throwing", () => {
  for (const bad of ["{oops", "[]", '{"schema":"other","version":1}', '{"schema":"consolecheat-trophies","version":2,"earned":[],"revealed":[]}', '{"schema":"consolecheat-trophies","version":1,"earned":"x","revealed":[]}']) {
    const s = new Mem();
    s.data.set(STORE_KEY, bad);
    const r = loadState(s);
    assert.equal(r.status, "corrupt", bad);
    assert.deepEqual(r.state, emptyState());
    assert.equal(s.data.get(STORE_KEY), bad, "loading never overwrites the old value");
  }
  assert.equal(loadState(new Mem()).status, "empty");
  assert.equal(loadState(null).status, "blocked");
  const throwing = { getItem() { throw new Error("denied"); } };
  assert.equal(loadState(throwing).status, "blocked");
  assert.equal(saveState({ setItem() { throw new Error("quota"); } }, emptyState()), false);
});

test("invalid ids and broken imported games are rejected", () => {
  const ok = parseState(serializeState({ ...emptyState(), earned: ["ok-1"] }));
  assert.ok(ok);
  const weird = JSON.parse(serializeState(emptyState()));
  weird.earned = ["fine", "<script>", 5, "fine"];
  assert.deepEqual(parseState(JSON.stringify(weird))?.earned, ["fine"]);
  const badGame = JSON.parse(serializeState({ ...emptyState(), imported: [imported] }));
  badGame.imported[0].trophies[0].grade = "wood";
  assert.equal(parseState(JSON.stringify(badGame)), null);
});

test("reset removes only consolecheat-trophies-v1", () => {
  const s = new Mem();
  s.data.set(STORE_KEY, "{}");
  s.data.set("consolecheat-ex6-merkliste-v1", "M");
  s.data.set("consolecheat-lang", "de");
  s.data.set("consolecheat-theme", "dark");
  s.data.set("consolecheat-levels-v1", "L");
  assert.equal(resetStore(s), true);
  assert.deepEqual([...s.data.keys()].sort(), ["consolecheat-ex6-merkliste-v1", "consolecheat-lang", "consolecheat-levels-v1", "consolecheat-theme"]);
  assert.deepEqual(s.calls, ["remove:" + STORE_KEY]);
});

test("toggle adds and removes ids", () => {
  assert.deepEqual(toggle(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggle(["a", "b"], "a"), ["b"]);
  assert.deepEqual(toggle(["a"], "a", true), ["a"]);
  assert.deepEqual(toggle([], "a", false), []);
});
