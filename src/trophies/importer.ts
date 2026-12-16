// Local import of the user's own trophy lists (JSON or CSV). Pure: no I/O.
import {
  countGrades,
  DESCRIPTION_MAX,
  isHttpUrl,
  isPlatform,
  NAME_MAX,
  normalize,
  type Game,
  type Grade,
  type Platform,
  type Trophy,
} from "./model.ts";

export const IMPORT_SCHEMA = "consolecheat-trophies-import";
export const IMPORT_VERSION = 1;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_GAMES = 1000;
export const IMPORT_MAX_TROPHIES = 20000;
export const MAX_REPORTED = 50;

export type ImportIssue = {
  line: number | null;
  code:
    | "size" | "empty" | "json" | "format" | "header" | "columns" | "game" | "name" | "grade" | "platform"
    | "hidden" | "rarity" | "dlc" | "source" | "description" | "duplicate" | "tooManyGames" | "tooManyTrophies" | "quote";
  detail?: string;
};

export type ImportResult = { ok: true; games: Game[]; trophies: number } | { ok: false; issues: ImportIssue[] };

const GRADE_WORDS: Record<string, Grade> = {
  platinum: "platinum", platin: "platinum", p: "platinum",
  gold: "gold", g: "gold",
  silver: "silver", silber: "silver", s: "silver",
  bronze: "bronze", b: "bronze",
};

export function parseGrade(value: unknown): Grade | null {
  if (typeof value !== "string") return null;
  return GRADE_WORDS[normalize(value)] ?? null;
}

export function parsePlatform(value: unknown): Platform | null {
  if (typeof value !== "string") return null;
  const v = normalize(value).replace(/[\s_-]/g, "");
  const map: Record<string, Platform> = { ps3: "PS3", playstation3: "PS3", ps4: "PS4", playstation4: "PS4", ps5: "PS5", playstation5: "PS5", vita: "Vita", psvita: "Vita", playstationvita: "Vita" };
  const p = map[v] ?? null;
  return p && isPlatform(p) ? p : null;
}

function parseBool(value: unknown, empty: boolean | null): boolean | null | undefined {
  if (value === undefined || value === null || value === "") return empty;
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const v = normalize(value);
  if (["true", "ja", "yes", "1", "x", "wahr"].includes(v)) return true;
  if (["false", "nein", "no", "0", "falsch"].includes(v)) return false;
  if (["unknown", "unbekannt", "?"].includes(v)) return null;
  return undefined;
}

function parseRarity(value: unknown): number | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace("%", "").replace(",", ".").trim()) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 100) return undefined;
  return Math.round(n * 100) / 100;
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
}

/** FNV-1a, base36. Stable ids so ticks survive a re-import of the same list. */
export function stableId(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

type Row = { line: number | null; game: unknown; gameSource: unknown; platform: unknown; name: unknown; description: unknown; grade: unknown; hidden: unknown; rarity: unknown; dlc: unknown; source: unknown };

function collect(rows: Row[]): ImportResult {
  const issues: ImportIssue[] = [];
  const games = new Map<string, Game>();
  const seen = new Set<string>();
  let total = 0;
  for (const row of rows) {
    const push = (code: ImportIssue["code"], detail?: string) => issues.push({ line: row.line, code, detail });
    const title = clean(row.game);
    const name = clean(row.name);
    const description = clean(row.description);
    const grade = parseGrade(row.grade);
    const platform = parsePlatform(row.platform);
    const hidden = parseBool(row.hidden, null);
    const dlc = parseBool(row.dlc, false);
    const rarity = parseRarity(row.rarity);
    const source = clean(row.source);
    const gameSource = clean(row.gameSource);
    const before = issues.length;
    if (!title || title.length > NAME_MAX) push("game");
    if (!name || name.length > NAME_MAX) push("name");
    if (description.length > DESCRIPTION_MAX) push("description");
    if (!grade) push("grade", clean(row.grade));
    if (!platform) push("platform", clean(row.platform));
    if (hidden === undefined) push("hidden", clean(row.hidden));
    if (dlc === undefined || dlc === null) push("dlc", clean(row.dlc));
    if (rarity === undefined) push("rarity", clean(row.rarity));
    if ((source && !isHttpUrl(source)) || (gameSource && !isHttpUrl(gameSource))) push("source");
    if (issues.length > before) continue;
    const gameKey = normalize(title);
    const trophyKey = gameKey + "|" + platform + "|" + normalize(name);
    if (seen.has(trophyKey)) {
      push("duplicate", name);
      continue;
    }
    seen.add(trophyKey);
    let game = games.get(gameKey);
    if (!game) {
      if (games.size >= IMPORT_MAX_GAMES) {
        issues.push({ line: row.line, code: "tooManyGames" });
        break;
      }
      game = {
        id: "u-" + stableId(gameKey),
        title,
        platforms: [],
        source: gameSource || null,
        complete: false,
        crosscheck: null,
        counts: countGrades([]),
        total: 0,
        file: null,
        origin: "import",
        trophies: [],
      };
      games.set(gameKey, game);
    }
    if (!game.source && gameSource) game.source = gameSource;
    total++;
    if (total > IMPORT_MAX_TROPHIES) {
      issues.push({ line: row.line, code: "tooManyTrophies" });
      break;
    }
    const trophy: Trophy = {
      id: "u-" + stableId(trophyKey),
      name,
      description: description || null,
      grade: grade as Grade,
      hidden: hidden as boolean | null,
      rarity: rarity as number | null,
      dlc: dlc as boolean,
      platform: platform as Platform,
      source: source || null,
    };
    game.trophies.push(trophy);
    if (!game.platforms.includes(trophy.platform)) game.platforms.push(trophy.platform);
  }
  if (issues.length) return { ok: false, issues: issues.slice(0, MAX_REPORTED) };
  const list = [...games.values()].map((g) => ({ ...g, platforms: [...g.platforms].sort(), counts: countGrades(g.trophies), total: g.trophies.length }));
  for (const g of list) {
    if (g.counts.platinum > 1) return { ok: false, issues: [{ line: null, code: "grade", detail: g.title + ": more than one platinum" }] };
  }
  if (!list.length) return { ok: false, issues: [{ line: null, code: "empty" }] };
  return { ok: true, games: list, trophies: total };
}

// ---------- JSON with line numbers ----------

type Located = { value: unknown; line: number };

/** A small JSON parser that also returns the line where each object starts (for error messages). */
export function parseJsonLines(text: string): { ok: true; value: unknown; lines: Map<unknown, number> } | { ok: false; line: number } {
  let i = 0;
  let line = 1;
  const lines = new Map<unknown, number>();
  const fail = (): never => {
    throw new SyntaxError(String(line));
  };
  const ws = () => {
    while (i < text.length) {
      const c = text[i];
      if (c === "\n") line++;
      else if (c !== " " && c !== "\t" && c !== "\r") break;
      i++;
    }
  };
  const str = (): string => {
    let out = "";
    i++;
    while (i < text.length) {
      const c = text[i++];
      if (c === '"') return out;
      if (c === "\n") fail();
      if (c === "\\") {
        const e = text[i++];
        const map: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (e === "u") {
          const hex = text.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail();
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else if (e in map) out += map[e];
        else fail();
      } else out += c;
    }
    return fail();
  };
  const value = (depth: number): Located => {
    if (depth > 64) fail();
    ws();
    const at = line;
    const c = text[i];
    if (c === "{") {
      i++;
      const obj: Record<string, unknown> = {};
      lines.set(obj, at);
      ws();
      if (text[i] === "}") {
        i++;
        return { value: obj, line: at };
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const key = str();
        ws();
        if (text[i++] !== ":") fail();
        obj[key] = value(depth + 1).value;
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return { value: obj, line: at };
        }
        fail();
      }
    }
    if (c === "[") {
      i++;
      const arr: unknown[] = [];
      lines.set(arr, at);
      ws();
      if (text[i] === "]") {
        i++;
        return { value: arr, line: at };
      }
      for (;;) {
        arr.push(value(depth + 1).value);
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return { value: arr, line: at };
        }
        fail();
      }
    }
    if (c === '"') return { value: str(), line: at };
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 40));
    if (m) {
      i += m[0].length;
      return { value: Number(m[0]), line: at };
    }
    for (const [word, v] of [["true", true], ["false", false], ["null", null]] as const) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return { value: v, line: at };
      }
    }
    return fail();
  };
  try {
    const root = value(0).value;
    ws();
    if (i < text.length) fail();
    return { ok: true, value: root, lines };
  } catch (error) {
    return { ok: false, line: Number((error as Error).message) || line };
  }
}

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseImportJson(text: string): ImportResult {
  const parsed = parseJsonLines(text);
  if (!parsed.ok) return { ok: false, issues: [{ line: parsed.line, code: "json" }] };
  const root = parsed.value;
  let list: unknown;
  if (Array.isArray(root)) list = root;
  else if (plain(root)) {
    if (root.schema !== IMPORT_SCHEMA || root.version !== IMPORT_VERSION) return { ok: false, issues: [{ line: 1, code: "format" }] };
    list = root.games;
  }
  if (!Array.isArray(list)) return { ok: false, issues: [{ line: 1, code: "format" }] };
  const rows: Row[] = [];
  const issues: ImportIssue[] = [];
  for (const game of list) {
    const gl = parsed.lines.get(game) ?? null;
    if (!plain(game) || !Array.isArray(game.trophies)) {
      issues.push({ line: gl, code: "game" });
      continue;
    }
    for (const t of game.trophies) {
      const tl = parsed.lines.get(t) ?? gl;
      if (!plain(t)) {
        issues.push({ line: tl, code: "name" });
        continue;
      }
      rows.push({
        line: tl,
        game: game.title,
        gameSource: game.source ?? "",
        platform: t.platform ?? game.platform,
        name: t.name,
        description: t.description ?? "",
        grade: t.grade,
        hidden: t.hidden ?? null,
        rarity: t.rarity ?? null,
        dlc: t.dlc ?? false,
        source: t.source ?? "",
      });
    }
  }
  if (issues.length) return { ok: false, issues: issues.slice(0, MAX_REPORTED) };
  if (!rows.length) return { ok: false, issues: [{ line: null, code: "empty" }] };
  return collect(rows);
}

// ---------- CSV ----------

export const CSV_COLUMNS = ["game", "platform", "name", "grade", "description", "hidden", "rarity", "dlc", "source", "game_source"] as const;
const REQUIRED = ["game", "platform", "name", "grade"] as const;

/** Splits CSV into records (RFC 4180 quotes, "" escapes, quoted line breaks) with the line each record starts on. */
export function splitCsv(text: string, sep: string): { ok: true; records: { line: number; cells: string[] }[] } | { ok: false; line: number } {
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  let quoteLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n") line++;
        cell += c;
      }
      continue;
    }
    if (c === '"' && cell === "") {
      quoted = true;
      quoteLine = line;
    } else if (c === sep) {
      cells.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      cells.push(cell);
      if (cells.some((x) => x.trim() !== "")) records.push({ line: start, cells });
      cells = [];
      cell = "";
      line++;
      start = line;
    } else cell += c;
  }
  if (quoted) return { ok: false, line: quoteLine };
  cells.push(cell);
  if (cells.some((x) => x.trim() !== "")) records.push({ line: start, cells });
  return { ok: true, records };
}

export function parseImportCsv(text: string): ImportResult {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const split = splitCsv(text, sep);
  if (!split.ok) return { ok: false, issues: [{ line: split.line, code: "quote" }] };
  const [head, ...body] = split.records;
  if (!head) return { ok: false, issues: [{ line: null, code: "empty" }] };
  const names = head.cells.map((c) => normalize(c).replace(/\s+/g, "_"));
  const index: Record<string, number> = {};
  names.forEach((n, i) => {
    if ((CSV_COLUMNS as readonly string[]).includes(n)) index[n] = i;
  });
  const missing = REQUIRED.filter((n) => index[n] === undefined);
  if (missing.length) return { ok: false, issues: [{ line: head.line, code: "header", detail: missing.join(", ") }] };
  const issues: ImportIssue[] = [];
  const rows: Row[] = [];
  for (const rec of body) {
    if (rec.cells.length > head.cells.length) {
      issues.push({ line: rec.line, code: "columns" });
      continue;
    }
    const get = (n: string) => (index[n] === undefined ? "" : (rec.cells[index[n]] ?? ""));
    rows.push({
      line: rec.line,
      game: get("game"),
      gameSource: get("game_source"),
      platform: get("platform"),
      name: get("name"),
      description: get("description"),
      grade: get("grade"),
      hidden: get("hidden"),
      rarity: get("rarity"),
      dlc: get("dlc"),
      source: get("source"),
    });
  }
  if (issues.length) return { ok: false, issues: issues.slice(0, MAX_REPORTED) };
  if (!rows.length) return { ok: false, issues: [{ line: null, code: "empty" }] };
  return collect(rows);
}

/** Size check, then JSON or CSV by name or first character. */
export function parseImport(text: string, fileName = "", bytes?: number): ImportResult {
  const size = bytes ?? new TextEncoder().encode(text).length;
  if (size > IMPORT_MAX_BYTES) return { ok: false, issues: [{ line: null, code: "size" }] };
  const body = text.replace(/^\uFEFF/, "");
  if (!body.trim()) return { ok: false, issues: [{ line: null, code: "empty" }] };
  const json = /\.json$/i.test(fileName) || (!/\.csv$/i.test(fileName) && /^\s*[[{]/.test(body));
  return json ? parseImportJson(body) : parseImportCsv(body);
}
