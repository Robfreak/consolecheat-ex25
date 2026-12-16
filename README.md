# Trophäen-Datenbank · consolecheat-ex25

Trophäenlisten durchsuchen, nach Plattform, Stufe, versteckt, DLC und Seltenheit filtern und den eigenen Fortschritt lokal abhaken. Teil der consolecheat-Werkzeuge. Inoffiziell, nicht von Sony. Kein PSN-Login.

**Live:** https://robfreak.github.io/consolecheat-ex25/ (nachdem GitHub Pages eingeschaltet ist, siehe unten)

> **Auswahl, keine vollständige Liste.** Die Seite enthält nur Trophäen, die in einer frei nutzbaren Quelle stehen. Das sind derzeit **2 Spiele mit 56 Trophäen**. Eigene Listen lassen sich per JSON oder CSV importieren.

## Datenquelle

| | |
| --- | --- |
| Quelle | [Wikidata](https://www.wikidata.org/): alle Objekte, die eine Instanz von *Platinum trophy* (Q123348925), *Gold trophy* (Q123348933), *Silver trophy* (Q123348917) oder *Bronze trophy* (Q123348929) sind |
| Lizenz | **CC0 1.0** (strukturierte Wikidata-Daten) |
| Stand | 2026-12-16 (`data-src/wikidata-trophies.json`) |
| Enthalten | Baldur's Gate 3 (PS5): 55 Trophäen (1 Platin, 2 Gold, 4 Silber, 48 Bronze), vollständig · Grand Theft Auto IV (PS3): 1 Trophäe, **Teilliste** |
| Pro Spiel/Trophäe | Name, Stufe, Plattform, versteckt (ja/nein/unklar), DLC, Link auf das Wikidata-Objekt |
| Nicht enthalten | Beschreibungen, Seltenheit (%) |

**Abgleich:** Für Baldur's Gate 3 wurden die Namen und die Spalte „Hidden“ mit der Erfolgsliste von [bg3.wiki](https://bg3.wiki/wiki/Achievements) verglichen (`data-src/crosscheck-bg3wiki.json`, nur Namen und Ja/Nein, keine Texte). Alle 54 Erfolge stimmen mit Wikidata überein, dazu kommt die Platin-Trophäe. Das Spiel gilt deshalb als vollständig. Bei 9 Trophäen widersprechen sich die beiden Quellen bei „versteckt“; dort steht „unklar“ (`hidden: null`), und die Trophäe wird wie eine versteckte verdeckt.

**Warum so wenig?** Eine vollständige, frei nutzbare Trophäen-Datenbank gibt es nicht. Geprüft wurden:

- **PSN / PlayStation-APIs:** nur mit Login; nicht verwendet.
- **PSNProfiles, Exophase, PlayStationTrophies/TrueTrophies:** Fan-Seiten, deren Bedingungen das automatische Auslesen und Weiterverwenden nicht erlauben; nicht verwendet.
- **Kaggle „Gaming Profiles 2025 (Steam, PlayStation, Xbox)“:** als CC0 markiert, die PlayStation-Daten wurden laut Projekt aber von Exophase und TrueTrophies gesammelt. Der Hochlader kann dafür keine Rechte einräumen; außerdem ist der Download nur mit Kaggle-Konto möglich. Nicht verwendet.
- **bg3.wiki:** CC BY-SA/CC BY-NC-SA; die Erfolgs-Beschreibungen sind aber Texte von Larian und nicht frei lizenziert. Nur als Abgleich für Namen und „versteckt“ genutzt.
- **Wikidata:** CC0, verwendet. Derzeit sind dort nur sehr wenige Trophäen als eigene Objekte erfasst.

Gegenüber „allen Trophäen“ fehlen also praktisch alle Spiele, alle Beschreibungen und alle Seltenheitswerte. Seltenheit wird nie geschätzt: ohne Quelle bleibt das Feld leer und der Filter zeigt die Trophäe unter „unbekannt“.

### Daten aktualisieren

```
node scripts/fetch-wikidata.mjs   # holt den Wikidata-Stand nach data-src/ (nur von Hand, Netz)
npm run data                      # baut public/data/ aus data-src/ (offline)
```

`npm run build` ruft nur `scripts/build-data.mjs` auf und braucht kein Netz. Ein Test prüft, dass `public/data/` genau dem entspricht, was das Skript aus `data-src/` erzeugt.

### Datenformat (ausgeliefert)

- `public/data/index.json`: `{ schema: "consolecheat-trophies-data", version: 1, selection: true, example: false, source: {…}, totals, games: [{ id, title, platforms, source, complete, crosscheck, counts, total, file }] }`
- `public/data/games/<id>.json` (ein Shard pro Spiel, wird erst bei Bedarf vom selben Host geladen): `{ schema, version, game, trophies: [{ id, name, description, grade, hidden, rarity, dlc, platform, source }] }`
- `grade`: `platinum | gold | silver | bronze`; `platform`: `PS3 | PS4 | PS5 | Vita`; `hidden`: `true | false | null` (unklar); `rarity`: Prozent oder `null`; `description`: Text oder `null`.

## Eigene Listen importieren

JSON oder CSV, höchstens **5 MB**, 1000 Spiele, 20.000 Trophäen. Es wird alles oder nichts importiert; Fehler stehen mit Zeilennummer da.

**CSV** (Komma oder Semikolon, Kopfzeile Pflicht, Anführungszeichen nach RFC 4180):

```
game,platform,name,grade,description,hidden,rarity,dlc,source,game_source
Mein Spiel,PS5,Erste Schritte,Bronze,Tutorial abschließen,nein,,nein,,
```

Pflicht: `game`, `platform` (PS3/PS4/PS5/Vita), `name`, `grade` (Platin/Gold/Silber/Bronze oder platinum/gold/silver/bronze). Optional: `description` (≤ 1000 Zeichen), `hidden` (ja/nein/leer = unklar), `rarity` (0–100, nur mit Quelle), `dlc` (ja/nein), `source` und `game_source` (http/https).

**JSON:**

```json
{ "schema": "consolecheat-trophies-import", "version": 1,
  "games": [{ "title": "Mein Spiel", "source": "https://…", "platform": "PS5",
    "trophies": [{ "name": "Erste Schritte", "grade": "bronze", "hidden": false }] }] }
```

Eine reine Liste von Spielen (`[{ title, trophies }]`) geht auch. Importierte Spiele sind als „Eigener Import“ markiert. IDs werden stabil aus Spiel, Plattform und Name gebildet, damit Häkchen einen erneuten Import überstehen.

## Funktionen

- Suche über Spiele und Trophäen, ohne Rücksicht auf Akzente (é = e, ß = ss), 200 ms entprellt. Versteckte Trophäen werden über ihren Namen erst gefunden, wenn sie aufgedeckt sind.
- Filter: Plattform, Stufe (als Reiter), versteckt (alle/versteckt/sichtbar/unklar), DLC, Seltenheit (unter 10 %, 10–50 %, ab 50 %, unbekannt).
- Spiel-Detail mit Anzahl je Stufe, Liste, Fortschritt in % und Platin-Anzeige.
- Versteckte Trophäen sind verdeckt (unscharfer Platzhalter, nicht der echte Text) bis zum Klick; das Aufdecken wird pro Trophäe gespeichert.
- Ergebnisse seitenweise (50 pro Seite), damit es auch bei großen Importen auf 390 px flüssig bleibt.
- Abgleich mit der Spiele-Merkliste: zeigt, welche deiner Spiele Trophäendaten haben, sonst „Keine Trophäendaten vorhanden“ mit Hinweis auf den Import.

## Steuerung

- Tastatur: `/` springt in die Suche, Pfeil hoch/runter bewegt durch die Ergebnisse, Enter öffnet bzw. hakt ab, Escape geht zurück.
- Controller (Standard-Mapping): Steuerkreuz oder linker Stick bewegt, × öffnet/hakt ab (bei verdeckten Trophäen deckt der erste Druck auf), ○ zurück, L1/R1 wechseln den Stufen-Reiter. Der erste Abruf eines Pads (beim Laden, nach Reconnect oder bei einem anderen Pad) löst nichts aus (`pollPad` wie in consolecheat-ex15).
- In Textfeldern greifen keine Kürzel und keine Pad-Aktionen.

## Speicher

- Eigener Schlüssel `consolecheat-trophies-v1`: `{ schema: "consolecheat-trophies", version: 1, earned: [ids], revealed: [ids], imported: [Spiele], merkliste: bool }`. Unlesbares oder eine andere Version fällt auf leer zurück (mit Hinweis) und wird erst beim nächsten Speichern ersetzt. Export und Import als JSON-Datei.
- `consolecheat-ex6-merkliste-v1` (Spiele-Merkliste) wird **nur gelesen** (`getItem`), nie geschrieben.
- `consolecheat-lang` und `consolecheat-theme` wie bei allen Werkzeugen. Der Löschknopf unter Datenschutz entfernt nur `consolecheat-trophies-v1`.

## Offline und Datenschutz

Keine Anfragen an Dritte zur Laufzeit: Schriften kommen per `@fontsource` (nur woff2) vom selben Host, die Trophäendaten sind statische JSON-Dateien im Build. `scripts/check-dist.mjs` prüft den Build auf fremde Hosts. Quellen-Links sind normale Links und laden nichts, bevor man sie anklickt.

## Entwickeln

```
npm ci
npm test        # node --experimental-strip-types --test src/trophies/*.test.ts
npm run build   # Daten, tsc, vite build, check-dist
npm run preview # http://localhost:4250/consolecheat-ex25/
```

Code in `src/trophies/`. Base-Pfad `/consolecheat-ex25/`.

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet, baut und veröffentlicht `dist/` auf den Branch `gh-pages`. Einmalig in den Repo-Einstellungen: **Settings → Pages → Deploy from a branch → `gh-pages` / `(root)`**.
