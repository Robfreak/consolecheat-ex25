import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copy, fill, initialLang, isLang } from "./messages.ts";
import { IMPORT_MAX_BYTES } from "./importer.ts";

function shape(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path + ":" + [...value.matchAll(/\{([A-Za-z0-9]+)\}/g)].map((m) => m[1]).sort().join(",")];
  if (value && typeof value === "object") return Object.keys(value).sort().flatMap((key) => shape((value as Record<string, unknown>)[key], path + "." + key));
  return [path + ":?"];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

test("German and English have the same keys and placeholders", () => {
  assert.deepEqual(shape(copy.de), shape(copy.en));
  for (const lang of ["de", "en"] as const) {
    for (const line of shape(copy[lang])) assert.ok(!line.endsWith(":?"), line);
    for (const s of strings(copy[lang])) assert.ok(s.trim().length > 0);
  }
});

test("German is the default language", () => {
  assert.equal(initialLang(null), "de");
  assert.equal(initialLang("fr"), "de");
  assert.equal(initialLang("en"), "en");
  assert.ok(isLang("de"));
  assert.equal(fill("{a} und {b}", { a: 1 }), "1 und {b}");
});

test("the UI labels the data as a selection and never claims all trophies", () => {
  assert.equal(copy.de.selectionBadge, "Auswahl, keine vollständige Liste");
  assert.equal(copy.en.selectionBadge, "A selection, not a complete list");
  assert.equal(copy.de.noData, "Keine Trophäendaten vorhanden.");
  assert.match(copy.de.noDataHint, /importieren/);
  assert.match(copy.de.merklisteNone, /Keine Trophäendaten vorhanden/);
  assert.match(copy.de.rarityOptions.unknown, /unbekannt/);
  assert.match(copy.en.rarityOptions.unknown, /unknown/);
  for (const s of strings(copy.de)) {
    for (const m of s.matchAll(/(alle|sämtliche|vollständige)[nr]? (Trophäen|Liste)/gi)) {
      const before = s.slice(0, m.index);
      const quoted = before.lastIndexOf("„") > before.lastIndexOf("“");
      const negated = /keine\s*$|kein\s*$|nicht\s*$/i.test(before) || /vollständige Trophäen-Datenbank gibt es nicht/.test(s);
      assert.ok(quoted || negated || /keine vollständige Liste/.test(s), "claim in: " + s);
    }
  }
  for (const s of strings(copy.en)) assert.doesNotMatch(s.replace(/“all trophies”/g, ""), /\ball trophies\b/i, s);
  assert.doesNotMatch(copy.de.title + copy.en.title, /alle|all/i);
});

test("storage note, Datenquelle and import limits are stated", () => {
  for (const lang of ["de", "en"] as const) {
    assert.match(copy[lang].storageNote, /consolecheat-trophies-v1/);
    assert.match(copy[lang].storageNote, /consolecheat-ex6-merkliste-v1/);
    assert.match(copy[lang].sourceText, /Wikidata/);
    assert.match(copy[lang].sourceText, /CC0/);
    assert.match(copy[lang].sourceLicense, /CC0 1\.0/);
    assert.match(copy[lang].importNote, /5 MB/);
    assert.match(copy[lang].importIssueLine, /\{line\}/);
    assert.equal(new Set(Object.values(copy[lang].importIssues)).size, Object.keys(copy[lang].importIssues).length, "every import issue has its own message");
  }
  assert.equal(IMPORT_MAX_BYTES, 5 * 1024 * 1024);
});

test("the UI wires a11y, spoilers, keyboard and pad as specified", () => {
  const ui = readFileSync(new URL("./TrophyDb.tsx", import.meta.url), "utf8");
  assert.match(ui, /aria-live="polite"/);
  assert.match(ui, /role="alert"/);
  assert.match(ui, /aria-pressed=\{secret \? undefined : done\}/);
  assert.match(ui, /role="progressbar"/);
  assert.match(ui, /event\.key === "\/"/, "/ focuses the search");
  assert.match(ui, /isTextField\(target\)/, "no shortcuts in text fields");
  assert.match(ui, /isTextField\(document\.activeElement/, "no pad actions in text fields");
  assert.match(ui, /pollPad\(firstPad\(pads\), memory\)/);
  assert.match(ui, /setTimeout\(\(\) => setDebounced\(query\), 200\)/, "debounced search");
  // A hidden trophy that is not revealed renders a placeholder, never its real name or description.
  const secretBranch = ui.slice(ui.indexOf("{secret ? ("), ui.indexOf(") : (", ui.indexOf("{secret ? (")));
  assert.match(secretBranch, /"x"\.repeat/);
  assert.doesNotMatch(secretBranch, /\{t\.name\}|t\.description/);
  assert.match(ui, /className="spoiler"/);
  assert.match(ui, /revealed: toggle\(store\.revealed, t\.id, true\)/, "reveal state is stored per trophy");
  assert.match(ui, /data-testid="no-data"/);
  assert.match(ui, /text\.noData/);
  assert.match(ui, /pageSlice\(result\.trophies/);
});
