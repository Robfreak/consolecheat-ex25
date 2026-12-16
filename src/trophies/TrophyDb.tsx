import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadIndex, loadShard, type Fetcher } from "./data.ts";
import { cycle, firstPad, isTextField, moveIndex, pollPad, type PadAction, type PadMemory } from "./gamepad.ts";
import { CSV_COLUMNS, parseImport, type ImportIssue } from "./importer.ts";
import { matchMerkliste, readMerkliste, type MerklisteResult } from "./merkliste.ts";
import { fill, type Copy, type Lang } from "./messages.ts";
import {
  DEFAULT_FILTERS,
  GRADE_TABS,
  GRADES,
  PLATFORMS,
  filtersActive,
  gameProgress,
  pageSlice,
  search,
  trophyMatches,
  type DataIndex,
  type DlcFilter,
  type Filters,
  type Game,
  type GameMeta,
  type HiddenFilter,
  type RarityFilter,
  type Trophy,
} from "./model.ts";
import { loadState, parseState, saveState, serializeState, toggle, type LoadStatus, type StorageLike, type StoreState } from "./storage.ts";

type View = { kind: "list" } | { kind: "game"; id: string };

function localStore(): StorageLike | null {
  try {
    localStorage.getItem("consolecheat-theme");
    return localStorage;
  } catch {
    return null;
  }
}

const sameOrigin: Fetcher = (url) => fetch(url, { credentials: "same-origin" });

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function issueText(text: Copy, issue: ImportIssue): string {
  const msg = fill(text.importIssues[issue.code], { detail: issue.detail ?? "" });
  return issue.line === null ? msg : fill(text.importIssueLine, { line: issue.line, msg });
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

function GradeBadge({ grade, text }: { grade: Trophy["grade"]; text: Copy }) {
  return <span className={"grade-badge grade-" + grade}>{text.grades[grade]}</span>;
}

export function TrophyDb({ text, lang, generation }: { text: Copy; lang: Lang; generation: number }) {
  const base = import.meta.env.BASE_URL;
  const [index, setIndex] = useState<DataIndex | null>(null);
  const [dataState, setDataState] = useState<"loading" | "ok" | "failed">("loading");
  const [shards, setShards] = useState<Record<string, Game>>({});
  const [store, setStore] = useState<StoreState>(() => loadState(localStore()).state);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(() => loadState(localStore()).status);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [view, setView] = useState<View>({ kind: "list" });
  const [pages, setPages] = useState({ games: 1, trophies: 1 });
  const [notice, setNotice] = useState("");
  const [importIssues, setImportIssues] = useState<string[]>([]);
  const [paste, setPaste] = useState("");
  const [merk, setMerk] = useState<MerklisteResult | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loadingAll = useRef(false);

  // Reset (Datenschutz) remounts via generation; re-read the key.
  useEffect(() => {
    const loaded = loadState(localStore());
    setStore(loaded.state);
    setLoadStatus(loaded.status);
  }, [generation]);

  useEffect(() => {
    let alive = true;
    loadIndex(base, sameOrigin)
      .then((idx) => {
        if (!alive) return;
        setIndex(idx);
        setDataState("ok");
      })
      .catch(() => alive && setDataState("failed"));
    return () => {
      alive = false;
    };
  }, [base]);

  const ensureShards = useCallback(
    (metas: readonly GameMeta[]) => {
      const missing = metas.filter((m) => m.origin === "shipped" && !shards[m.id]);
      if (!missing.length) return;
      Promise.all(missing.map((m) => loadShard(base, m, sameOrigin).catch(() => null))).then((games) => {
        setShards((prev) => {
          const next = { ...prev };
          for (const g of games) if (g) next[g.id] = g;
          return next;
        });
      });
    },
    [base, shards],
  );

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => setPages({ games: 1, trophies: 1 }), [debounced, filters]);

  const shippedMetas = useMemo<GameMeta[]>(() => index?.games ?? [], [index]);
  const allGames = useMemo<Game[]>(
    () => [...shippedMetas.map((m) => shards[m.id] ?? { ...m, trophies: [] }), ...store.imported],
    [shippedMetas, shards, store.imported],
  );

  // Trophy-level search and filters need the shards: load them all once (same origin, small).
  useEffect(() => {
    if (!index || loadingAll.current) return;
    if (debounced.trim() || filtersActive(filters)) {
      loadingAll.current = true;
      ensureShards(index.games);
    }
  }, [index, debounced, filters, ensureShards]);

  const earned = useMemo(() => new Set(store.earned), [store.earned]);
  const revealed = useMemo(() => new Set(store.revealed), [store.revealed]);
  const result = useMemo(() => search(allGames, debounced, filters, revealed), [allGames, debounced, filters, revealed]);

  const readMerk = useCallback(() => setMerk(readMerkliste(localStore())), []);
  useEffect(() => {
    readMerk();
    const onStorage = () => readMerk();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onStorage);
    };
  }, [readMerk]);

  function commit(next: StoreState) {
    setStore(next);
    if (!saveState(localStore(), next)) setNotice(text.saveFailed);
    else if (loadStatus === "corrupt") setLoadStatus("ok");
  }

  function openGame(id: string) {
    const meta = allGames.find((g) => g.id === id);
    if (meta) ensureShards([meta]);
    setView({ kind: "game", id });
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>("[data-row]")?.focus());
  }

  function goBack() {
    if (view.kind === "game") {
      const id = view.id;
      setView({ kind: "list" });
      requestAnimationFrame(() => {
        const row = listRef.current?.querySelector<HTMLElement>('[data-game="' + id + '"]');
        (row ?? searchRef.current)?.focus();
      });
    } else searchRef.current?.focus();
  }

  function activateTrophy(t: Trophy) {
    if (t.hidden !== false && !revealed.has(t.id)) {
      commit({ ...store, revealed: toggle(store.revealed, t.id, true) });
      return;
    }
    commit({ ...store, earned: toggle(store.earned, t.id) });
  }

  function rows(): HTMLElement[] {
    return Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
  }

  function moveFocus(delta: number) {
    const list = rows();
    const current = list.indexOf(document.activeElement as HTMLElement);
    const next = moveIndex(current, list.length, delta);
    if (next >= 0) {
      list[next].focus();
      list[next].scrollIntoView({ block: "nearest" });
    }
  }

  const padRef = useRef<(a: PadAction) => void>(() => {});
  padRef.current = (action: PadAction) => {
    if (action === "up") moveFocus(-1);
    else if (action === "down") moveFocus(1);
    else if (action === "select") {
      const list = rows();
      const active = document.activeElement as HTMLElement | null;
      if (active && list.includes(active)) active.click();
      else list[0]?.focus();
    } else if (action === "back") goBack();
    else if (action === "prevTab" || action === "nextTab") {
      setFilters((f) => ({ ...f, grade: cycle(GRADE_TABS, f.grade, action === "nextTab" ? 1 : -1) }));
    }
  };

  useEffect(() => {
    let memory: PadMemory | null = null;
    let frame = 0;
    const tick = () => {
      const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : null;
      const polled = pollPad(firstPad(pads), memory);
      memory = polled.memory;
      if (!isTextField(document.activeElement as HTMLElement | null)) for (const a of polled.actions) padRef.current(a);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (isTextField(target)) {
        if (target === searchRef.current && event.key === "ArrowDown") {
          event.preventDefault();
          rows()[0]?.focus();
        } else if (target === searchRef.current && event.key === "Escape" && query) {
          setQuery("");
        }
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (target && target.closest("[data-row]")) {
          event.preventDefault();
          moveFocus(event.key === "ArrowDown" ? 1 : -1);
        }
      } else if (event.key === "Escape") {
        if (view.kind === "game") {
          event.preventDefault();
          goBack();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function runImport(textIn: string, name: string, bytes?: number) {
    setImportIssues([]);
    const res = parseImport(textIn, name, bytes);
    if (!res.ok) {
      setImportIssues(res.issues.map((i) => issueText(text, i)));
      setNotice(text.importNothing);
      return;
    }
    const ids = new Set(res.games.map((g) => g.id));
    const kept = store.imported.filter((g) => !ids.has(g.id));
    const replaced = kept.length !== store.imported.length;
    commit({ ...store, imported: [...kept, ...res.games] });
    setNotice(fill(text.importDone, { games: res.games.length, trophies: res.trophies }) + (replaced ? " " + text.importReplaced : ""));
    setPaste("");
  }

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setImportIssues([text.importIssues.size]);
      setNotice(text.importNothing);
      return;
    }
    await runImport(await file.text(), file.name, file.size);
  }

  async function onProgressFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setNotice(text.progressInvalid);
      return;
    }
    const next = parseState(await file.text());
    if (!next) {
      setNotice(text.progressInvalid);
      return;
    }
    commit(next);
    setNotice(text.progressImported);
  }

  const importedTrophies = store.imported.reduce((n, g) => n + g.trophies.length, 0);
  const games = pageSlice(result.games, pages.games);
  const trophies = pageSlice(result.trophies, pages.trophies);
  const current = view.kind === "game" ? allGames.find((g) => g.id === view.id) ?? null : null;
  const q = debounced.trim();

  const filterBar = (
    <div className="flex flex-col gap-3" role="group" aria-label={text.filtersHeading}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={text.gradeLegend} data-testid="grade-tabs">
        <span className="w-24 text-sm text-subtle">{text.gradeLegend}</span>
        {GRADE_TABS.map((g) => (
          <Chip key={g} pressed={filters.grade === g} onClick={() => setFilters({ ...filters, grade: g })}>
            {text.grades[g]}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={text.platformLegend}>
        <span className="w-24 text-sm text-subtle">{text.platformLegend}</span>
        {PLATFORMS.map((p) => (
          <Chip
            key={p}
            pressed={filters.platforms.includes(p)}
            onClick={() =>
              setFilters({ ...filters, platforms: filters.platforms.includes(p) ? filters.platforms.filter((x) => x !== p) : [...filters.platforms, p] })
            }
          >
            {p}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={text.hiddenLegend}>
        <span className="w-24 text-sm text-subtle">{text.hiddenLegend}</span>
        {(["all", "hidden", "visible", "unknown"] as HiddenFilter[]).map((h) => (
          <Chip key={h} pressed={filters.hidden === h} onClick={() => setFilters({ ...filters, hidden: h })}>
            {text.hiddenOptions[h]}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={text.dlcLegend}>
        <span className="w-24 text-sm text-subtle">{text.dlcLegend}</span>
        {(["all", "base", "dlc"] as DlcFilter[]).map((d) => (
          <Chip key={d} pressed={filters.dlc === d} onClick={() => setFilters({ ...filters, dlc: d })}>
            {text.dlcOptions[d]}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={text.rarityLegend}>
        <span className="w-24 text-sm text-subtle">{text.rarityLegend}</span>
        {(["all", "rare", "uncommon", "common", "unknown"] as RarityFilter[]).map((r) => (
          <Chip key={r} pressed={filters.rarity === r} onClick={() => setFilters({ ...filters, rarity: r })}>
            {text.rarityOptions[r]}
          </Chip>
        ))}
      </div>
      <p className="text-xs text-subtle">{text.rarityNote}</p>
      {filtersActive(filters) ? (
        <button type="button" className="btn btn-ghost self-start" onClick={() => setFilters(DEFAULT_FILTERS)}>
          {text.resetFilters}
        </button>
      ) : null}
    </div>
  );

  function trophyRow(t: Trophy, rowIndex: number, game?: GameMeta) {
    const secret = t.hidden !== false && !revealed.has(t.id);
    const done = earned.has(t.id);
    return (
      <li key={t.id} className="trophy-row">
        <button
          type="button"
          data-row={rowIndex}
          data-trophy={t.id}
          className={"row-btn" + (done ? " is-earned" : "")}
          aria-pressed={secret ? undefined : done}
          aria-label={secret ? text.revealLabel + (game ? " · " + game.title : "") : undefined}
          onClick={() => activateTrophy(t)}
        >
          <span className="check" aria-hidden="true">
            {done ? "✓" : ""}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span className="flex flex-wrap items-center gap-2">
              <GradeBadge grade={t.grade} text={text} />
              {secret ? (
                <>
                  <span className="spoiler" aria-hidden="true" data-testid="spoiler">
                    {"x".repeat(Math.min(24, Math.max(8, t.name.length)))}
                  </span>
                  <span className="text-sm text-muted">
                    {text.hiddenTitle} · <span className="text-steel">{text.reveal}</span>
                  </span>
                </>
              ) : (
                <span className="font-medium text-fg">{t.name}</span>
              )}
              {t.hidden === true ? <span className="tag">{text.hiddenBadge}</span> : null}
              {t.hidden === null ? <span className="tag">{text.hiddenUnknown}</span> : null}
              {t.dlc ? <span className="tag">{text.dlcBadge}</span> : null}
            </span>
            {secret ? null : <span className="text-sm text-muted">{t.description ?? text.noDescription}</span>}
            <span className="text-xs text-subtle">
              {t.platform}
              {game ? " · " + game.title : ""} · {t.rarity === null ? text.rarityUnknown : fill(text.rarity, { n: t.rarity.toLocaleString(lang) })}
            </span>
          </span>
        </button>
        {t.source ? (
          <a className="src-link" href={t.source} rel="noopener noreferrer">
            {text.sourceLink}
          </a>
        ) : null}
      </li>
    );
  }

  function gameRow(meta: GameMeta, rowIndex: number) {
    const loaded = meta.origin === "import" ? (meta as Game) : shards[meta.id];
    const prog = loaded ? gameProgress(loaded, earned) : null;
    return (
      <li key={meta.id}>
        <button type="button" data-row={rowIndex} data-game={meta.id} className="row-btn" onClick={() => openGame(meta.id)}>
          <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span className="font-medium text-fg">{meta.title}</span>
            <span className="text-sm text-muted">
              {fill(text.gameRow, { title: meta.title, platforms: meta.platforms.join(", "), total: meta.total })}
              {meta.origin === "import" ? " · " + text.imported : !meta.complete ? " · " + text.partial : ""}
            </span>
          </span>
          {prog ? (
            <span className="shrink-0 text-sm text-subtle">
              {fill(text.gameRowProgress, { earned: prog.earned, total: prog.total, percent: prog.percent })}
              {prog.platinum ? " · 🏆" : ""}
            </span>
          ) : null}
        </button>
      </li>
    );
  }

  let listBody: ReactNode;
  if (view.kind === "game") {
    if (!current) listBody = <p className="text-muted">{text.noData}</p>;
    else {
      const loaded = current.origin === "import" || shards[current.id] ? current : null;
      const prog = gameProgress(current, earned);
      const shown = current.trophies.filter((t) => trophyMatches(t, filters));
      const hasPlat = current.trophies.some((t) => t.grade === "platinum");
      listBody = (
        <section aria-labelledby="game-title" data-testid="game-detail">
          <button type="button" className="btn btn-ghost" onClick={goBack} data-testid="back">
            ← {text.back}
          </button>
          <h2 id="game-title" className="mt-4 font-display text-3xl font-semibold tracking-tight">
            {current.title}
          </h2>
          <p className="mt-1 text-sm text-muted">{current.platforms.join(", ")}</p>
          <p className="mt-2 text-sm text-subtle" data-testid="completeness">
            {current.origin === "import"
              ? text.importedNote
              : current.complete && current.crosscheck
                ? fill(text.completeNote, { source: current.crosscheck.replace(/^https?:\/\/([^/]+).*$/, "$1") })
                : fill(text.partialNote, { n: current.total })}
            {current.source ? (
              <>
                {" "}
                <a className="text-steel underline-offset-4 hover:underline" href={current.source} rel="noopener noreferrer">
                  {text.gameSource}
                </a>
              </>
            ) : null}
          </p>
          <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-subtle">{text.detailCounts}</h3>
          <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="counts">
            {GRADES.map((g) => (
              <div key={g} className={"panel rounded-lg px-3 py-2 count-" + g}>
                <dt className="text-xs text-subtle">{text.grades[g]}</dt>
                <dd className="font-display text-2xl font-semibold">{current.counts[g]}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted">{text.progress}:</span>
            <span className="font-medium" data-testid="progress">
              {fill(text.progressValue, { earned: prog.earned, total: prog.total, percent: prog.percent })}
            </span>
            <span className={prog.platinum ? "badge-ok" : "tag"} data-testid="platinum">
              {hasPlat ? (prog.platinum ? "🏆 " + text.platinumEarned : text.platinumOpen) : prog.platinum ? "🏆 100 %" : text.noPlatinum}
            </span>
          </div>
          <div className="progress mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={prog.percent} aria-label={text.progress}>
            <span style={{ width: prog.percent + "%" }} />
          </div>
          <div className="mt-6">{filterBar}</div>
          {loaded ? (
            <ul className="mt-4 flex flex-col gap-2" aria-label={fill(text.listLabel, { title: current.title })}>
              {shown.map((t, i) => trophyRow(t, i))}
            </ul>
          ) : (
            <p className="mt-4 text-muted">{text.dataLoading}</p>
          )}
          {loaded && !shown.length ? <p className="mt-4 text-muted">{text.noHits}</p> : null}
        </section>
      );
    }
  } else {
    const nothing = !result.games.length && !result.trophies.length;
    listBody = (
      <>
        <div className="flex flex-col gap-2">
          <label htmlFor="trophy-search" className="text-sm font-medium text-fg">
            {text.searchLabel}
          </label>
          <input
            id="trophy-search"
            ref={searchRef}
            type="search"
            className="field w-full"
            value={query}
            placeholder={text.searchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            data-testid="search"
          />
        </div>
        <div className="mt-4">{filterBar}</div>
        <p className="sr-only" aria-live="polite">
          {fill(text.resultsSummary, { games: result.games.length, trophies: result.trophies.length })}
        </p>
        {nothing && q ? (
          <div className="panel mt-6 rounded-xl px-4 py-4" data-testid="no-data">
            <p className="font-medium text-fg">{text.noData}</p>
            <p className="mt-1 text-sm text-muted">{fill(text.noDataHint, { q })}</p>
          </div>
        ) : null}
        {nothing && !q ? <p className="mt-6 text-muted">{text.noHits}</p> : null}
        {result.games.length ? (
          <>
            <h2 className="mt-6 font-display text-xl font-semibold tracking-tight">{fill(text.resultsGames, { n: result.games.length })}</h2>
            <ul className="mt-2 flex flex-col gap-2" data-testid="game-results">
              {games.shown.map((h, i) => gameRow(h.game, i))}
            </ul>
            {games.more ? (
              <button type="button" className="btn btn-ghost mt-2" onClick={() => setPages({ ...pages, games: pages.games + 1 })}>
                {fill(text.more, { n: result.games.length - games.shown.length })}
              </button>
            ) : null}
          </>
        ) : null}
        {result.trophies.length ? (
          <>
            <h2 className="mt-6 font-display text-xl font-semibold tracking-tight">{fill(text.resultsTrophies, { n: result.trophies.length })}</h2>
            <ul className="mt-2 flex flex-col gap-2" data-testid="trophy-results">
              {trophies.shown.map((h, i) => (h.kind === "trophy" ? trophyRow(h.trophy, games.shown.length + i, h.game) : null))}
            </ul>
            {trophies.more ? (
              <button type="button" className="btn btn-ghost mt-2" onClick={() => setPages({ ...pages, trophies: pages.trophies + 1 })}>
                {fill(text.more, { n: result.trophies.length - trophies.shown.length })}
              </button>
            ) : null}
          </>
        ) : null}
      </>
    );
  }

  const merkMatches = merk?.ok ? matchMerkliste(merk.entries, allGames) : [];

  return (
    <div className="flex flex-col gap-8">
      <div className="panel selection rounded-xl px-4 py-4" data-testid="selection">
        <p className="font-display text-lg font-semibold text-fg">{text.selectionBadge}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          {index ? fill(text.selectionText, { games: index.totals.games, trophies: index.totals.trophies }) : dataState === "failed" ? text.dataFailed : text.dataLoading}
        </p>
      </div>
      {loadStatus === "corrupt" ? (
        <p className="notice-bad" role="alert">
          {text.storeCorrupt}
        </p>
      ) : null}
      {loadStatus === "blocked" ? (
        <p className="notice-bad" role="alert">
          {text.storeBlocked}
        </p>
      ) : null}
      <p aria-live="polite" className="min-h-6 text-sm text-fg" data-testid="notice">
        {notice}
      </p>
      <div ref={listRef} data-testid="list">
        {listBody}
      </div>

      <section aria-labelledby="merk-heading" className="panel rounded-xl px-4 py-4">
        <h2 id="merk-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.merklisteHeading}
        </h2>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={store.merkliste} onChange={(e) => commit({ ...store, merkliste: e.target.checked })} />
          {text.merklisteToggle}
        </label>
        {store.merkliste ? (
          merk && !merk.ok ? (
            <p className="mt-2 text-sm text-muted">{text.merklisteErrors[merk.error]}</p>
          ) : merk ? (
            <>
              <p className="mt-2 text-sm text-muted">
                {fill(text.merklisteSummary, { with: merkMatches.filter((m) => m.game).length, total: merkMatches.length })}
              </p>
              <ul className="mt-2 flex flex-col gap-1" data-testid="merkliste">
                {merkMatches.slice(0, 200).map(({ entry, game }) => (
                  <li key={entry.name} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-fg">{entry.name}</span>
                    {game ? (
                      <button type="button" className="chip" onClick={() => openGame(game.id)}>
                        {text.merklisteHas} · {text.openGame}
                      </button>
                    ) : (
                      <span className="tag">{text.merklisteNone}</span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : null
        ) : null}
      </section>

      <section aria-labelledby="import-heading" className="panel rounded-xl px-4 py-4" id="import">
        <h2 id="import-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.importHeading}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{text.importNote}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="btn btn-ghost cursor-pointer">
            {text.importFile}
            <input
              type="file"
              accept=".json,.csv,application/json,text/csv"
              className="sr-only"
              data-testid="import-file"
              onChange={(e) => {
                void onImportFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              download(
                "trophaeen-vorlage.csv",
                CSV_COLUMNS.join(",") + "\nBeispielspiel,PS5,Erste Schritte,Bronze,Tutorial abschließen,nein,,nein,,\n",
                "text/csv",
              )
            }
          >
            {text.importTemplate}
          </button>
          {store.imported.length ? (
            <button
              type="button"
              className="btn btn-bad"
              onClick={() => {
                commit({ ...store, imported: [] });
                setNotice(text.importCleared);
              }}
            >
              {text.importClear}
            </button>
          ) : null}
        </div>
        <label htmlFor="import-paste" className="mt-3 block text-sm font-medium">
          {text.importPaste}
        </label>
        <textarea id="import-paste" className="field mt-1 h-28 w-full font-mono text-sm" value={paste} onChange={(e) => setPaste(e.target.value)} data-testid="import-paste" />
        <button type="button" className="btn btn-primary mt-2" disabled={!paste.trim()} onClick={() => void runImport(paste, "")} data-testid="import-run">
          {text.importButton}
        </button>
        {store.imported.length ? <p className="mt-2 text-sm text-muted">{fill(text.importCount, { games: store.imported.length, trophies: importedTrophies })}</p> : null}
        {importIssues.length ? (
          <ul className="notice-bad mt-2 flex flex-col gap-1 text-sm" role="alert" data-testid="import-issues">
            {importIssues.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section aria-labelledby="progress-heading" className="panel rounded-xl px-4 py-4">
        <h2 id="progress-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.progressHeading}
        </h2>
        <p className="mt-2 text-sm text-muted">{text.progressNote}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => download("consolecheat-trophies-v1.json", serializeState(store), "application/json")}>
            {text.exportProgress}
          </button>
          <label className="btn btn-ghost cursor-pointer">
            {text.importProgress}
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              data-testid="progress-file"
              onChange={(e) => {
                void onProgressFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </section>

      <section aria-labelledby="source-heading" className="panel rounded-xl px-4 py-4" data-testid="datenquelle">
        <h2 id="source-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.sourceHeading}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{fill(text.sourceText, { date: index?.source.retrieved ?? "–" })}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted">{text.sourceMissing}</p>
        <p className="mt-2 text-sm font-medium text-fg">{text.sourceLicense}</p>
      </section>
    </div>
  );
}
