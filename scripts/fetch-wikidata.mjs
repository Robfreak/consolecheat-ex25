// Refreshes data-src/wikidata-trophies.json from Wikidata (CC0).
// Run by hand only: node scripts/fetch-wikidata.mjs
// It is NOT part of npm run build or CI; the build reads the committed snapshot,
// so the app and its build never contact a third party.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const UA = "consolecheat-ex25-data/1.0 (https://github.com/Robfreak/consolecheat-ex25)";
// Wikidata classes for the four PlayStation trophy grades.
export const GRADE_CLASSES = {
  Q123348925: "platinum",
  Q123348933: "gold",
  Q123348917: "silver",
  Q123348929: "bronze",
};
// Wikidata items for PlayStation platforms.
export const PLATFORM_ITEMS = {
  Q10683: "PS3",
  Q5014725: "PS4",
  Q63184502: "PS5",
  Q188808: "Vita",
};
const SECRET = "Q138798415"; // "secret achievement" (P1552 has characteristic)

async function sparql(query) {
  const url = "https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query);
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/sparql-results+json" } });
  if (!res.ok) throw new Error("SPARQL " + res.status);
  return (await res.json()).results.bindings;
}

async function entities(ids, props) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const url =
      "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languagefallback=1&languages=en|de|mul&props=" +
      props + "&ids=" + ids.slice(i, i + 50).join("|");
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error("wbgetentities " + res.status);
    Object.assign(out, (await res.json()).entities);
  }
  return out;
}

const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
const label = (e, lang) => e?.labels?.[lang]?.value ?? e?.labels?.mul?.value ?? e?.labels?.en?.value ?? null;
const itemValues = (e, p) => (e.claims?.[p] ?? []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
const stringValues = (e, p) => (e.claims?.[p] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter((v) => typeof v === "string");

const values = Object.keys(GRADE_CLASSES).map((q) => "wd:" + q).join(" ");
const rows = await sparql("SELECT DISTINCT ?item WHERE { VALUES ?grade { " + values + " } ?item wdt:P31 ?grade. }");
const ids = [...new Set(rows.map((r) => qid(r.item.value)))].sort();
const items = await entities(ids, "labels|claims");
const gameIds = [...new Set(ids.flatMap((id) => itemValues(items[id], "P361")))].sort();
const games = await entities(gameIds, "labels");

const trophies = ids.map((id) => {
  const e = items[id];
  const grades = itemValues(e, "P31").map((q) => GRADE_CLASSES[q]).filter(Boolean);
  return {
    qid: id,
    name: label(e, "en"),
    grades,
    secret: itemValues(e, "P1552").includes(SECRET),
    games: itemValues(e, "P361"),
    platforms: itemValues(e, "P400").map((q) => PLATFORM_ITEMS[q]).filter(Boolean).sort(),
    playstationTrophiesId: stringValues(e, "P14405")[0] ?? null,
    exactMatch: stringValues(e, "P2888").sort(),
  };
});

const snapshot = {
  source: "Wikidata",
  license: "CC0 1.0",
  query: "items that are an instance of Platinum/Gold/Silver/Bronze trophy (" + Object.keys(GRADE_CLASSES).join(", ") + ")",
  retrieved: new Date().toISOString().slice(0, 10),
  games: Object.fromEntries(gameIds.map((g) => [g, { en: label(games[g], "en"), de: label(games[g], "de") }])),
  trophies,
};

const target = fileURLToPath(new URL("../data-src/wikidata-trophies.json", import.meta.url));
writeFileSync(target, JSON.stringify(snapshot, null, 2) + "\n");
console.log("wrote " + trophies.length + " trophies in " + gameIds.length + " games to data-src/wikidata-trophies.json");
