import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MERKLISTE_KEY, matchMerkliste, parseMerkliste, readMerkliste, titleKey } from "./merkliste.ts";
import { countGrades, type GameMeta } from "./model.ts";

const file = JSON.stringify({
  schema: "consolecheat-ex6-merkliste",
  version: 1,
  lists: {
    backlog: [{ titleIds: ["PPSA01234"], name: "Baldur’s Gate 3™", note: "" }, { name: "Unbekanntes Spiel" }],
    playing: [{ name: "baldur's gate 3" }],
    completed: [{ nope: 1 }],
  },
});

const meta: GameMeta = { id: "wd-Q64441774", title: "Baldur's Gate 3", platforms: ["PS5"], source: null, complete: true, crosscheck: null, counts: countGrades([]), total: 55, file: null, origin: "shipped" };

test("the Merkliste is only read, never written", () => {
  const calls: string[] = [];
  const spy = {
    getItem(k: string) {
      calls.push("get:" + k);
      return file;
    },
    setItem() {
      calls.push("set");
    },
    removeItem() {
      calls.push("remove");
    },
  };
  const r = readMerkliste(spy);
  assert.ok(r.ok);
  assert.deepEqual(calls, ["get:" + MERKLISTE_KEY]);
  const src = readFileSync(new URL("./merkliste.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /setItem|removeItem|\.clear\(/);
  for (const name of ["TrophyDb.tsx", "App.tsx", "storage.ts"]) {
    const text = readFileSync(new URL("./" + name, import.meta.url), "utf8");
    assert.doesNotMatch(text, /setItem\(\s*MERKLISTE_KEY|consolecheat-ex6-merkliste-v1"\s*,/, name);
  }
});

test("Merkliste games are matched; games without data get the honest notice", () => {
  const r = parseMerkliste(file);
  assert.ok(r.ok);
  assert.deepEqual(r.entries.map((e) => e.name), ["Baldur’s Gate 3™", "Unbekanntes Spiel"], "duplicates counted once");
  const m = matchMerkliste(r.entries, [meta]);
  assert.equal(m[0].game?.id, "wd-Q64441774");
  assert.equal(m[1].game, null);
  assert.equal(titleKey("Baldur’s Gate 3™"), titleKey("BALDUR'S GATE 3"));
});

test("Merkliste errors are reported, not thrown", () => {
  assert.deepEqual(parseMerkliste(null), { ok: false, error: "missing" });
  assert.deepEqual(parseMerkliste("{"), { ok: false, error: "json" });
  assert.deepEqual(parseMerkliste('{"schema":"x","version":1}'), { ok: false, error: "schema" });
  assert.deepEqual(parseMerkliste('{"schema":"consolecheat-ex6-merkliste","version":9}'), { ok: false, error: "version" });
  assert.deepEqual(parseMerkliste('{"schema":"consolecheat-ex6-merkliste","version":1}'), { ok: false, error: "shape" });
  assert.deepEqual(readMerkliste(null), { ok: false, error: "blocked" });
  assert.deepEqual(readMerkliste({ getItem() { throw new Error("x"); } }), { ok: false, error: "blocked" });
});
